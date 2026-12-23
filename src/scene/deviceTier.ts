export interface DeviceHints {
  deviceMemory: number | undefined;
  cpuCores: number | undefined;
  isSmallViewport: boolean;
}

/**
 * Safari (and so every iOS browser) has no `deviceMemory` and reports a reduced
 * `hardwareConcurrency`: judged by cores alone, an iPhone 17 Pro Max landed in
 * the low-end tier. The core count only counts when memory is reported too.
 */
export function isLowEndDevice({ deviceMemory, cpuCores, isSmallViewport }: DeviceHints): boolean {
  if (typeof deviceMemory !== 'number') return false;
  if (deviceMemory <= 3) return true;
  return isSmallViewport && typeof cpuCores === 'number' && cpuCores <= 4;
}
