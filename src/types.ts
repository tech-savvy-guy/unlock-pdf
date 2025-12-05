// ============================================================================
// Core Types and Interfaces
// ============================================================================

export interface RemovePasswordOptions {
  inputPath: string;
  outputPath: string;
  password: string;
}

// ============================================================================
// Error Classes
// ============================================================================

export class PDFPasswordError extends Error {
  constructor(message: string, public readonly code: string) {
    super(message);
    this.name = 'PDFPasswordError';
  }
}

export class PDFCorruptedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PDFCorruptedError';
  }
}

export class FileNotFoundError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FileNotFoundError';
  }
}

// ============================================================================
// CLI Types
// ============================================================================

export interface PackageManager {
  name: string;
  checkCmd: string;
  installCmd: string;
  sudoRequired: boolean;
}

export interface FileEntry {
  name: string;
  path: string;
  isDirectory: boolean;
  size?: number;
}

