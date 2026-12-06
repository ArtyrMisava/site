export {};

declare global {
  interface DusDesktopWorkbook {
    id: string;
    name: string;
    data: ArrayBuffer;
  }

  interface DusDesktopMigrationResult {
    status: 'canceled' | 'error' | 'imported';
    message?: string;
    entries?: Record<string, string>;
    importedCount?: number;
    backupPath?: string | null;
  }

  interface DusDesktopBridge {
    readonly isDesktop: true;
    readonly platform: string;
    migrateLegacyData(entries: Record<string, string>): Promise<DusDesktopMigrationResult>;
    pickExcelWorkbook(): Promise<DusDesktopWorkbook | null>;
    readExcelWorkbook(id: string): Promise<ArrayBuffer>;
    writeExcelWorkbook(id: string, data: ArrayBuffer): Promise<void>;
  }

  interface Window {
    dusDesktop?: DusDesktopBridge;
  }
}
