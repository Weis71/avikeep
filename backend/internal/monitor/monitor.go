// Package monitor samples container-level resource usage (CPU, memory, disk,
// network) for Administration, Server status. It reads
// straight from the Linux /proc filesystem and syscall.Statfs — no external
// metrics library, no network calls — which is valid here because this
// backend always runs inside the Linux Alpine Docker container in this
// deployment. Every reader degrades gracefully (Snapshot.Available reflects
// what actually resolved) rather than panicking if a read ever fails.
//
// These are the BACKEND CONTAINER's own resource numbers, not the host
// machine's — the correct scope for "how is this app's server doing," and
// the only thing actually visible from inside a container anyway.
package monitor

import (
	"fmt"
	"os"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"time"
)

// Snapshot is one point-in-time reading, exposed via Sampler.Latest().
type Snapshot struct {
	Timestamp time.Time `json:"timestamp"`
	Available bool      `json:"available"` // false only if EVERY reader failed (e.g. non-Linux)

	CPUPercent float64 `json:"cpu_percent"`
	NumCPU     int     `json:"num_cpu"`
	Load1      float64 `json:"load_1"`
	Load5      float64 `json:"load_5"`
	Load15     float64 `json:"load_15"`

	MemTotalBytes     uint64  `json:"mem_total_bytes"`
	MemUsedBytes      uint64  `json:"mem_used_bytes"`
	MemAvailableBytes uint64  `json:"mem_available_bytes"`
	MemPercent        float64 `json:"mem_percent"`

	// Process-level Go heap, distinct from container memory above — lets the
	// dashboard separate "the box is full" from "this process is leaking".
	HeapAllocBytes uint64 `json:"heap_alloc_bytes"`
	HeapSysBytes   uint64 `json:"heap_sys_bytes"`

	DiskTotalBytes uint64  `json:"disk_total_bytes"`
	DiskUsedBytes  uint64  `json:"disk_used_bytes"`
	DiskFreeBytes  uint64  `json:"disk_free_bytes"`
	DiskPercent    float64 `json:"disk_percent"`

	NetRxBytesPerSec float64 `json:"net_rx_bytes_per_sec"`
	NetTxBytesPerSec float64 `json:"net_tx_bytes_per_sec"`

	Goroutines    int   `json:"goroutines"`
	UptimeSeconds int64 `json:"uptime_seconds"`
}

// HistoryPoint is a compact slice of a Snapshot kept in the rolling history
// ring, so the dashboard's charts are fully populated the moment the tab
// opens instead of building up from empty client-side.
type HistoryPoint struct {
	Timestamp time.Time `json:"t"`
	CPU       float64   `json:"cpu"`
	Mem       float64   `json:"mem"`
	RxBps     float64   `json:"rx"`
	TxBps     float64   `json:"tx"`
}

// historyCap bounds the ring: 150 samples at the 2s tick = the last 5 minutes.
const historyCap = 150

// Sampler owns the rolling state needed to turn cumulative /proc counters
// into rates (CPU %, network throughput) and periodically refreshes an
// in-memory snapshot so request handlers never block on a /proc read.
type Sampler struct {
	mu           sync.RWMutex
	latest       Snapshot
	history      []HistoryPoint
	storagePath  string
	startedAt    time.Time
	prevCPU      cpuTimes
	prevNet      netTotals
	prevSampleAt time.Time
}

// NewSampler constructs a Sampler and takes an immediate first sample so
// Latest() is never a zero-value snapshot before the first tick.
func NewSampler(storagePath string) *Sampler {
	s := &Sampler{storagePath: storagePath, startedAt: time.Now(), prevSampleAt: time.Now()}
	s.prevCPU, _ = readCPUTimes()
	s.prevNet, _ = readNetTotals()
	s.sample()
	return s
}

// Run samples on a fixed interval until stop is closed. Intended to be
// started as a single long-lived goroutine from main.go.
func (s *Sampler) Run(interval time.Duration, stop <-chan struct{}) {
	ticker := time.NewTicker(interval)
	defer ticker.Stop()
	for {
		select {
		case <-ticker.C:
			s.sample()
		case <-stop:
			return
		}
	}
}

// Latest returns the most recently taken snapshot. Safe for concurrent use.
func (s *Sampler) Latest() Snapshot {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.latest
}

// History returns a copy of the rolling snapshot history, oldest first.
func (s *Sampler) History() []HistoryPoint {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]HistoryPoint, len(s.history))
	copy(out, s.history)
	return out
}

func (s *Sampler) sample() {
	now := time.Now()
	var memStats runtime.MemStats
	runtime.ReadMemStats(&memStats)
	snap := Snapshot{
		Timestamp:      now,
		Goroutines:     runtime.NumGoroutine(),
		NumCPU:         runtime.NumCPU(),
		HeapAllocBytes: memStats.HeapAlloc,
		HeapSysBytes:   memStats.HeapSys,
		UptimeSeconds:  int64(now.Sub(s.startedAt).Seconds()),
	}

	if l1, l5, l15, err := readLoadAvg(); err == nil {
		snap.Load1, snap.Load5, snap.Load15 = l1, l5, l15
	}

	if cpu, err := readCPUTimes(); err == nil {
		prevIdle := s.prevCPU.idle + s.prevCPU.iowait
		curIdle := cpu.idle + cpu.iowait
		totalDelta := cpu.total() - s.prevCPU.total()
		idleDelta := curIdle - prevIdle
		if totalDelta > 0 {
			snap.CPUPercent = (1 - float64(idleDelta)/float64(totalDelta)) * 100
		}
		s.prevCPU = cpu
		snap.Available = true
	}

	if mem, err := readMemInfo(); err == nil {
		snap.MemTotalBytes = mem.total
		snap.MemAvailableBytes = mem.available
		if mem.total > mem.available {
			snap.MemUsedBytes = mem.total - mem.available
		}
		if mem.total > 0 {
			snap.MemPercent = float64(snap.MemUsedBytes) / float64(mem.total) * 100
		}
		snap.Available = true
	}

	if disk, err := readDiskUsage(s.storagePath); err == nil {
		snap.DiskTotalBytes = disk.total
		snap.DiskFreeBytes = disk.free
		if disk.total > disk.free {
			snap.DiskUsedBytes = disk.total - disk.free
		}
		if disk.total > 0 {
			snap.DiskPercent = float64(snap.DiskUsedBytes) / float64(disk.total) * 100
		}
		snap.Available = true
	}

	if net, err := readNetTotals(); err == nil {
		elapsed := now.Sub(s.prevSampleAt).Seconds()
		if elapsed > 0 {
			snap.NetRxBytesPerSec = float64(net.rx-s.prevNet.rx) / elapsed
			snap.NetTxBytesPerSec = float64(net.tx-s.prevNet.tx) / elapsed
		}
		s.prevNet = net
	}
	s.prevSampleAt = now

	s.mu.Lock()
	s.latest = snap
	s.history = append(s.history, HistoryPoint{
		Timestamp: snap.Timestamp,
		CPU:       snap.CPUPercent,
		Mem:       snap.MemPercent,
		RxBps:     snap.NetRxBytesPerSec,
		TxBps:     snap.NetTxBytesPerSec,
	})
	if len(s.history) > historyCap {
		s.history = s.history[len(s.history)-historyCap:]
	}
	s.mu.Unlock()
}

// ─── /proc readers ──────────────────────────────────────────────────────────

type cpuTimes struct {
	user, nice, system, idle, iowait, irq, softirq, steal uint64
}

func (c cpuTimes) total() uint64 {
	return c.user + c.nice + c.system + c.idle + c.iowait + c.irq + c.softirq + c.steal
}

func readCPUTimes() (cpuTimes, error) {
	data, err := os.ReadFile("/proc/stat")
	if err != nil {
		return cpuTimes{}, err
	}
	firstLine, _, _ := strings.Cut(string(data), "\n")
	fields := strings.Fields(firstLine)
	if len(fields) < 9 || fields[0] != "cpu" {
		return cpuTimes{}, fmt.Errorf("unexpected /proc/stat format")
	}
	vals := make([]uint64, 8)
	for i := 0; i < 8; i++ {
		v, err := strconv.ParseUint(fields[i+1], 10, 64)
		if err != nil {
			return cpuTimes{}, err
		}
		vals[i] = v
	}
	return cpuTimes{user: vals[0], nice: vals[1], system: vals[2], idle: vals[3], iowait: vals[4], irq: vals[5], softirq: vals[6], steal: vals[7]}, nil
}

type memInfoBytes struct{ total, available uint64 }

func readMemInfo() (memInfoBytes, error) {
	data, err := os.ReadFile("/proc/meminfo")
	if err != nil {
		return memInfoBytes{}, err
	}
	var m memInfoBytes
	for _, line := range strings.Split(string(data), "\n") {
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		switch fields[0] {
		case "MemTotal:":
			if v, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
				m.total = v * 1024
			}
		case "MemAvailable:":
			if v, err := strconv.ParseUint(fields[1], 10, 64); err == nil {
				m.available = v * 1024
			}
		}
	}
	if m.total == 0 {
		return memInfoBytes{}, fmt.Errorf("could not parse /proc/meminfo")
	}
	return m, nil
}

type diskUsageBytes struct{ total, free uint64 }

func readDiskUsage(path string) (diskUsageBytes, error) {
	var stat syscall.Statfs_t
	if err := syscall.Statfs(path, &stat); err != nil {
		return diskUsageBytes{}, err
	}
	bsize := uint64(stat.Bsize)
	return diskUsageBytes{total: stat.Blocks * bsize, free: stat.Bavail * bsize}, nil
}

func readLoadAvg() (l1, l5, l15 float64, err error) {
	data, err := os.ReadFile("/proc/loadavg")
	if err != nil {
		return 0, 0, 0, err
	}
	fields := strings.Fields(string(data))
	if len(fields) < 3 {
		return 0, 0, 0, fmt.Errorf("unexpected /proc/loadavg format")
	}
	l1, _ = strconv.ParseFloat(fields[0], 64)
	l5, _ = strconv.ParseFloat(fields[1], 64)
	l15, _ = strconv.ParseFloat(fields[2], 64)
	return l1, l5, l15, nil
}

type netTotals struct{ rx, tx uint64 }

func readNetTotals() (netTotals, error) {
	data, err := os.ReadFile("/proc/net/dev")
	if err != nil {
		return netTotals{}, err
	}
	var out netTotals
	lines := strings.Split(string(data), "\n")
	for i, line := range lines {
		if i < 2 { // two header lines
			continue
		}
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		iface, rest, ok := strings.Cut(line, ":")
		if !ok || strings.TrimSpace(iface) == "lo" {
			continue
		}
		fields := strings.Fields(rest)
		if len(fields) < 9 {
			continue
		}
		if rx, err := strconv.ParseUint(fields[0], 10, 64); err == nil {
			out.rx += rx
		}
		if tx, err := strconv.ParseUint(fields[8], 10, 64); err == nil {
			out.tx += tx
		}
	}
	return out, nil
}
