import os from 'os';
import path from 'path';
import fs from 'fs/promises';

import { promisify } from 'util';
import { exec } from 'child_process';

import {
  PDFPasswordError,
  PDFCorruptedError,
  FileNotFoundError,
  RemovePasswordOptions,
} from '@/types';

const execAsync = promisify(exec);

/**
 * Check if qpdf is installed on the system
 */
async function isQpdfAvailable(): Promise<boolean> {
  try {
    await execAsync('qpdf --version');
    return true;
  } catch {
    return false;
  }
}

/**
 * Remove password using qpdf (most reliable method)
 */
async function removePasswordWithQpdf(
  inputPath: string,
  outputPath: string,
  password: string
): Promise<void> {
  // Escape special characters in password for shell
  const escapedPassword = password.replace(/'/g, "'\\''");
  
  try {
    await execAsync(
      `qpdf --decrypt --password='${escapedPassword}' '${inputPath}' '${outputPath}'`
    );
  } catch (error) {
    if (error instanceof Error) {
      const errorMessage = error.message.toLowerCase();
      if (errorMessage.includes('invalid password') || 
          errorMessage.includes('password incorrect') ||
          errorMessage.includes('password is incorrect')) {
        throw new PDFPasswordError('Incorrect password provided', 'WRONG_PASSWORD');
      }
      if (errorMessage.includes('not a valid pdf') || 
          errorMessage.includes('damaged') ||
          errorMessage.includes('corrupt')) {
        throw new PDFCorruptedError(`PDF file appears to be corrupted: ${error.message}`);
      }
    }
    throw error;
  }
}

/**
 * Remove password from buffer using qpdf via temp files
 */
async function removePasswordWithQpdfBuffer(
  pdfBuffer: Buffer,
  password: string
): Promise<Buffer> {
  const tempDir = os.tmpdir();
  const tempInput = path.join(tempDir, `input-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
  const tempOutput = path.join(tempDir, `output-${Date.now()}-${Math.random().toString(36).slice(2)}.pdf`);
  
  try {
    await fs.writeFile(tempInput, pdfBuffer);
    await removePasswordWithQpdf(tempInput, tempOutput, password);
    const result = await fs.readFile(tempOutput);
    return result;
  } finally {
    // Clean up temp files
    try { await fs.unlink(tempInput); } catch { /* ignore */ }
    try { await fs.unlink(tempOutput); } catch { /* ignore */ }
  }
}

export async function removePassword(options: RemovePasswordOptions): Promise<void> {
  const { inputPath, outputPath, password } = options;

  try {
    // Check if input file exists
    try {
      await fs.access(inputPath);
    } catch {
      throw new FileNotFoundError(`Input file not found: ${inputPath}`);
    }

    // Read the password-protected PDF
    let pdfBytes: Buffer;
    try {
      pdfBytes = await fs.readFile(inputPath);
    } catch (error) {
      if (error instanceof Error) {
        throw new FileNotFoundError(`Failed to read file: ${error.message}`);
      }
      throw error;
    }

    // Validate PDF is not empty
    if (pdfBytes.length === 0) {
      throw new PDFCorruptedError('PDF file is empty');
    }

    // Use qpdf (required)
    if (!(await isQpdfAvailable())) {
      throw new Error('qpdf is not available. Please install qpdf to use this tool.');
    }

    try {
      await removePasswordWithQpdf(inputPath, outputPath, password);
      console.log(`Successfully removed password from ${inputPath} and saved to ${outputPath}`);
    } catch (error) {
      // Re-throw password/corruption errors as-is
      if (error instanceof PDFPasswordError || error instanceof PDFCorruptedError) {
        throw error;
      }
      // For other errors, wrap and re-throw
      throw new Error(`Failed to remove password: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  } catch (error) {
    // Re-throw custom errors as-is
    if (error instanceof PDFPasswordError || 
        error instanceof PDFCorruptedError || 
        error instanceof FileNotFoundError) {
      throw error;
    }
    
    if (error instanceof Error) {
      throw new Error(`Failed to remove password: ${error.message}`);
    }
    throw error;
  }
}

export async function removePasswordFromBuffer(
  pdfBuffer: Buffer,
  password: string
): Promise<Buffer> {
  try {
    // Validate buffer is not empty
    if (!pdfBuffer || pdfBuffer.length === 0) {
      throw new PDFCorruptedError('PDF buffer is empty');
    }

    // Use qpdf (required)
    if (!(await isQpdfAvailable())) {
      throw new Error('qpdf is not available. Please install qpdf to use this tool.');
    }

    try {
      return await removePasswordWithQpdfBuffer(pdfBuffer, password);
    } catch (error) {
      // Re-throw password/corruption errors as-is
      if (error instanceof PDFPasswordError || error instanceof PDFCorruptedError) {
        throw error;
      }
      // For other errors, wrap and re-throw
      throw new Error(`Failed to remove password: ${error instanceof Error ? error.message : 'Unknown error'}`);
    }
  } catch (error) {
    // Re-throw custom errors as-is
    if (error instanceof PDFPasswordError || error instanceof PDFCorruptedError) {
      throw error;
    }
    
    if (error instanceof Error) {
      throw new Error(`Failed to remove password: ${error.message}`);
    }
    throw error;
  }
}