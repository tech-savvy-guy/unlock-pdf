import os from 'os';
import path from 'path';
import chalk from 'chalk';
import fs from 'fs/promises';
import inquirer from 'inquirer';

import { promisify } from 'util';
import { exec } from 'child_process';

import { FileEntry } from '@/types';

const execAsync = promisify(exec);

/**
 * Format file size for display
 */
export function formatFileSize(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

/**
 * Expand home directory and resolve path
 */
export function expandPath(inputPath: string): string {
  if (inputPath.startsWith('~')) {
    return path.join(os.homedir(), inputPath.slice(1));
  }
  return path.resolve(inputPath);
}

/**
 * Get directory contents (directories and PDF files only)
 */
export async function getDirectoryContents(dirPath: string): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  
  try {
    const items = await fs.readdir(dirPath, { withFileTypes: true });
    
    for (const item of items) {
      // Skip hidden files
      if (item.name.startsWith('.')) continue;
      
      const fullPath = path.join(dirPath, item.name);
      
      if (item.isDirectory()) {
        entries.push({
          name: item.name,
          path: fullPath,
          isDirectory: true,
        });
      } else if (item.isFile() && item.name.toLowerCase().endsWith('.pdf')) {
        try {
          const stats = await fs.stat(fullPath);
          entries.push({
            name: item.name,
            path: fullPath,
            isDirectory: false,
            size: stats.size,
          });
        } catch {
          // Skip files we can't stat
        }
      }
    }
    
    // Sort: directories first, then files, both alphabetically
    entries.sort((a, b) => {
      if (a.isDirectory && !b.isDirectory) return -1;
      if (!a.isDirectory && b.isDirectory) return 1;
      return a.name.localeCompare(b.name);
    });
  } catch (error) {
    // Directory not readable
  }
  
  return entries;
}

/**
 * Interactive file browser using inquirer
 */
export async function selectPDFFile(startPath: string = process.cwd()): Promise<string> {
  let currentPath = startPath;
  
  while (true) {
    const entries = await getDirectoryContents(currentPath);
    
    // Build choices for the select prompt
    const choices: { name: string; value: string }[] = [];
    
    // Add parent directory option if not at root
    const parentPath = path.dirname(currentPath);
    if (parentPath !== currentPath) {
      choices.push({
        name: '..',
        value: '__PARENT__',
      });
    }
    
    // Add directory entries
    for (const entry of entries) {
      if (entry.isDirectory) {
        choices.push({
          name: chalk.blue(`${entry.name}/`),
          value: entry.path,
        });
      }
    }
    
    // Add PDF file entries
    for (const entry of entries) {
      if (!entry.isDirectory) {
        const sizeHint = entry.size ? chalk.dim(` (${formatFileSize(entry.size)})`) : '';
        choices.push({
          name: `${entry.name}${sizeHint}`,
          value: entry.path,
        });
      }
    }
    
    // If no choices available
    if (choices.length === 0) {
      choices.push({
        name: '(No PDF files or directories found)',
        value: '__EMPTY__',
      });
    }
    
    // Get relative path for display
    const displayPath = currentPath === process.cwd() 
      ? '.' 
      : path.relative(process.cwd(), currentPath) || currentPath;
    
    try {
      // Create a new inquirer instance for each prompt to avoid readline issues
      const prompt = inquirer.createPromptModule();
      
      const response = await prompt<{ selected: string }>([
        {
          type: 'list',
          name: 'selected',
          message: `Select a PDF file ${chalk.dim('(' + displayPath + ')')}`,
          pageSize: 15,
          loop: false,
          prefix: chalk.cyan('›'),
          choices: choices.map(c => c.name),
          filter: (value: string) => {
            // Map the display name back to the actual value
            const choice = choices.find(c => c.name === value);
            return choice?.value || value;
          },
        },
      ]);
      
      const selected = response.selected;
      
      // Clear the console output from the prompt
      if (process.stdout.isTTY) {
        // Move cursor up and clear the lines
        process.stdout.write('\x1b[1A\x1b[2K'); // Clear current line
      }
      
      if (selected === '__EMPTY__') {
        console.log('  ' + chalk.yellow('⚠') + ' No PDF files found in this directory. Please navigate to a different directory.');
        continue;
      }
      
      if (selected === '__PARENT__') {
        currentPath = parentPath;
        continue;
      }
      
      // Check if selection is a directory
      try {
        const stats = await fs.stat(selected);
        if (stats.isDirectory()) {
          currentPath = selected;
          continue;
        }
      } catch {
        // If we can't stat, treat as file selection
      }
      
      // Selection is a file - return it
      return selected;
      
    } catch (error) {
      // User cancelled (Ctrl+C)
      if ((error as any)?.name === 'ExitPromptError' || (error as any)?.isTtyError) {
        console.log('\n' + chalk.yellow('Operation cancelled.'));
        process.exit(0);
      }
      throw error;
    }
  }
}

/**
 * Validate PDF file
 */
export async function validatePDFFile(filePath: string): Promise<{ valid: boolean; error?: string; resolvedPath?: string }> {
  try {
    const resolvedPath = expandPath(filePath);
    
    // Check if file exists
    try {
      await fs.access(resolvedPath);
    } catch {
      return { valid: false, error: `File not found: ${filePath}` };
    }

    // Check if it's a file (not directory)
    const stats = await fs.stat(resolvedPath);
    if (!stats.isFile()) {
      return { valid: false, error: `Path is a directory, not a file: ${filePath}` };
    }

    // Check extension
    if (!resolvedPath.toLowerCase().endsWith('.pdf')) {
      return { valid: false, error: `File does not have .pdf extension: ${filePath}` };
    }

    // Check if file is readable
    try {
      await fs.access(resolvedPath, fs.constants.R_OK);
    } catch {
      return { valid: false, error: `File is not readable: ${filePath}` };
    }

    // Check if file is not empty
    if (stats.size === 0) {
      return { valid: false, error: `File is empty: ${filePath}` };
    }

    return { valid: true, resolvedPath };
  } catch (error) {
    return { 
      valid: false, 
      error: error instanceof Error ? error.message : `Failed to validate file: ${filePath}` 
    };
  }
}

/**
 * Format file info for display
 */
export async function formatFileInfo(filePath: string): Promise<string> {
  try {
    const stats = await fs.stat(filePath);
    const size = formatFileSize(stats.size);
    const modified = stats.mtime.toLocaleDateString();
    return `${size} • Modified: ${modified}`;
  } catch {
    return '';
  }
}

/**
 * Check if a PDF file is password-protected using qpdf
 */
export async function isPDFPasswordProtected(filePath: string): Promise<{ isProtected: boolean; error?: string }> {
  try {
    // Try to check if qpdf is available
    try {
      await execAsync('command -v qpdf');
    } catch {
      // qpdf not available, can't check
      return { isProtected: true }; // Assume protected to be safe
    }

    // Use qpdf to check if the PDF is encrypted
    // qpdf --show-encryption will exit with code 0 if not encrypted, code 2 if encrypted
    try {
      const { stdout } = await execAsync(`qpdf --show-encryption "${filePath}" 2>&1`);
      
      // Check the output for encryption indicators
      if (stdout.toLowerCase().includes('file is not encrypted')) {
        return { isProtected: false };
      }
      
      // If it mentions encryption settings, it's protected
      if (stdout.toLowerCase().includes('r = ') || stdout.toLowerCase().includes('user password')) {
        return { isProtected: true };
      }
      
      return { isProtected: false };
    } catch (error) {
      // If qpdf fails, check the error message
      const errorMessage = error instanceof Error ? error.message : String(error);
      
      if (errorMessage.toLowerCase().includes('invalid password')) {
        return { isProtected: true };
      }
      
      // For other errors, assume not protected
      return { isProtected: false };
    }
  } catch (error) {
    return { 
      isProtected: true, 
      error: error instanceof Error ? error.message : 'Failed to check PDF encryption status' 
    };
  }
}

