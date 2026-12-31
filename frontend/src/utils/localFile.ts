/** Whether a file of this device can still be read. A browser refuses one that was
 *  changed or removed on the disk since it was chosen. */
export const canBeRead = (content: Blob): Promise<boolean> => content.slice(0, 1).arrayBuffer().then(() => true, () => false)
