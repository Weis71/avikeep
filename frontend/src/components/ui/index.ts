/**
 * AVIkeep design system — public surface.
 *
 * Every screen imports from here, never from the individual files. That keeps
 * the primitives free to be reorganised (Badge and Chip share a file today;
 * they might not tomorrow) without a rename rippling through the app.
 *
 * The rules these encode, so they don't have to be rediscovered per screen:
 *
 *   Type      8 steps, text-2xs … text-3xl. No arbitrary text-[Npx].
 *   Radius    sm chips · md controls · lg cards · xl dialogs.
 *   Elevation shadow-xs rows · sm cards · md popovers · lg dialogs.
 *   Colour    semantic tokens only — success/warning/danger/info, plus
 *             surface/content/line. No raw hex in components.
 *   Motion    duration-fast/base/slow with ease-out. Nothing else.
 *   Height    Button, IconButton, Input and Select share CONTROL_HEIGHT, so
 *             controls of the same size always align in a row.
 */

export { cn } from './cn'
export type { ClassValue } from './cn'

export { Button, IconButton, CONTROL_HEIGHT } from './Button'
export type { ButtonProps, IconButtonProps, ButtonVariant, ButtonSize } from './Button'

export { Input, Textarea, Select } from './Input'
export type { InputProps, TextareaProps, SelectProps, SelectOption } from './Input'

export { Card, CardHeader, CardBody, CardFooter } from './Card'
export type { CardProps, CardHeaderProps, CardPadding } from './Card'

export { Dialog, Modal, Sheet } from './Dialog'
export type { DialogProps, DialogSize } from './Dialog'
export { ActionDialog, useWindow } from './ActionDialog'
export type { ActionDialogProps } from './ActionDialog'

export { PageHeader, PageBody, SectionLabel } from './PageHeader'
export type { PageHeaderProps } from './PageHeader'

export { Badge, Chip } from './Badge'
export type { BadgeProps, ChipProps, Tone } from './Badge'

export { Checkbox } from './Checkbox'

export { TabBar, Segmented } from './Tabs'
export type { TabDef } from './Tabs'

export { Notice } from './Notice'

export { Dropdown } from './Dropdown'
export type { DropdownProps, DropdownItem } from './Dropdown'

export { ContextMenu } from './ContextMenu'
export type { ContextMenuProps } from './ContextMenu'
export { overlayHost } from './overlay'

export { Tooltip } from './Tooltip'
export type { TooltipProps, TooltipSide } from './Tooltip'

export { default as Switch } from './Switch'
export type { SwitchProps } from './Switch'

export { ThemeSwitch } from './ThemeSwitch'
export type { ThemeSwitchProps } from './ThemeSwitch'

export {
  Spinner, Skeleton, SkeletonText, SkeletonRow, Divider, EmptyState,
} from './Feedback'
export type {
  SpinnerProps, SkeletonProps, SkeletonTextProps, DividerProps, EmptyStateProps, SpinnerSize,
} from './Feedback'
