export const VIEW_STATE_KEYS = {
  lastTab: 'tera_last_tab',
  lastBusinessId: 'tera_last_business_id',
  businessSubTab: 'tera_business_subtab',
  posSubTab: 'tera_pos_subtab',
  posHistoryFilter: 'tera_pos_history_filter',
  simulationSubTab: 'tera_simulation_subtab',
  catalogModeFilter: 'tera_catalog_mode_filter',
  adminSubTab: 'tera_admin_subtab',
  settingsSubTab: 'tera_settings_subtab',
  lastStaffBusinessCode: 'tera_last_staff_business_code',
  homeRangePreset: 'tera_home_range_preset',
  reportsRangePreset: 'tera_reports_range_preset',
  reportsDateFrom: 'tera_reports_date_from',
  reportsDateTo: 'tera_reports_date_to',
} as const;

export function readStoredEnum<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T
): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw && (allowed as readonly string[]).includes(raw)) {
      return raw as T;
    }
  } catch {
    // ignore storage errors
  }
  return fallback;
}

export function readStoredString(key: string): string {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

export function writeStoredValue(key: string, value: string): void {
  try {
    if (!value) {
      localStorage.removeItem(key);
    } else {
      localStorage.setItem(key, value);
    }
  } catch {
    // ignore storage errors
  }
}
