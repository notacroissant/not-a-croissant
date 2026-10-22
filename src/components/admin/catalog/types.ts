export interface ProductActions {
  save: (patch: Record<string, unknown>) => Promise<boolean>;
  remove: (id: string) => Promise<boolean>;
  saveConfig: (patch: Record<string, unknown>) => Promise<boolean>;
}
