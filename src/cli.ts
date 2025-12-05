#!/usr/bin/env node

import os from 'os';
import path from 'path';
import fs from 'fs/promises';

import { promisify } from 'util';
import { exec, spawn } from 'child_process';

import chalk from 'chalk';
import inquirer from 'inquirer';

import { Command } from 'commander';
import { removePassword } from '@/index';
import { selectPDFFile, validatePDFFile, formatFileInfo, isPDFPasswordProtected } from '@/utils';
import { PDFPasswordError, PDFCorruptedError, FileNotFoundError, PackageManager } from '@/types';

const execAsync = promisify(exec);

const program = new Command();

program
  .name('unlock-pdf')
  .description('Remove password protection from PDF files')
  .version('0.0.1');

// ============================================================================
// Dependency Management
// ============================================================================

const PACKAGE_MANAGERS: Record<string, PackageManager> = {
  apt: {
    name: 'apt',
    checkCmd: 'apt --version',
    installCmd: 'apt-get install -y qpdf',
    sudoRequired: true,
  },
  dnf: {
    name: 'dnf',
    checkCmd: 'dnf --version',
    installCmd: 'dnf install -y qpdf',
    sudoRequired: true,
  },
  yum: {
    name: 'yum',
    checkCmd: 'yum --version',
    installCmd: 'yum install -y qpdf',
    sudoRequired: true,
  },
  pacman: {
    name: 'pacman',
    checkCmd: 'pacman --version',
    installCmd: 'pacman -S --noconfirm qpdf',
    sudoRequired: true,
  },
  zypper: {
    name: 'zypper',
    checkCmd: 'zypper --version',
    installCmd: 'zypper install -y qpdf',
    sudoRequired: true,
  },
  apk: {
    name: 'apk',
    checkCmd: 'apk --version',
    installCmd: 'apk add qpdf',
    sudoRequired: true,
  },
  brew: {
    name: 'Homebrew',
    checkCmd: 'brew --version',
    installCmd: 'brew install qpdf',
    sudoRequired: false,
  },
  port: {
    name: 'MacPorts',
    checkCmd: 'port version',
    installCmd: 'port install qpdf',
    sudoRequired: true,
  },
  choco: {
    name: 'Chocolatey',
    checkCmd: 'choco --version',
    installCmd: 'choco install qpdf -y',
    sudoRequired: false, // Choco handles elevation itself
  },
  winget: {
    name: 'winget',
    checkCmd: 'winget --version',
    installCmd: 'winget install qpdf.qpdf --accept-source-agreements --accept-package-agreements',
    sudoRequired: false,
  },
  scoop: {
    name: 'Scoop',
    checkCmd: 'scoop --version',
    installCmd: 'scoop install qpdf',
    sudoRequired: false,
  },
};

/**
 * Check if a command exists on the system
 */
async function commandExists(cmd: string): Promise<boolean> {
  try {
    const checkCmd = process.platform === 'win32' ? `where ${cmd}` : `command -v ${cmd}`;
    await execAsync(checkCmd);
    return true;
  } catch {
    return false;
  }
}

/**
 * Check if qpdf is installed
 */
async function isQpdfInstalled(): Promise<boolean> {
  return commandExists('qpdf');
}

/**
 * Detect available package manager
 */
async function detectPackageManager(): Promise<PackageManager | null> {
  const platform = os.platform();
  
  // Define search order based on platform
  let searchOrder: string[];
  
  if (platform === 'darwin') {
    searchOrder = ['brew', 'port'];
  } else if (platform === 'win32') {
    searchOrder = ['winget', 'choco', 'scoop'];
  } else {
    // Linux - check common package managers
    searchOrder = ['apt', 'dnf', 'yum', 'pacman', 'zypper', 'apk', 'brew'];
  }
  
  for (const pm of searchOrder) {
    const manager = PACKAGE_MANAGERS[pm];
    try {
      await execAsync(manager.checkCmd);
      return manager;
    } catch {
      // Package manager not found, try next
    }
  }
  
  return null;
}

/**
 * Run command with sudo (spawns interactive terminal)
 */
async function runWithSudo(command: string): Promise<void> {
  return new Promise((resolve, reject) => {
    console.log(`\n  Running: sudo ${command}\n`);
    
    const args = command.split(' ');
    const child = spawn('sudo', args, {
      stdio: 'inherit', // Inherit stdio to allow password input
    });
    
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Command failed with exit code ${code}`));
      }
    });
    
    child.on('error', (err) => {
      reject(err);
    });
  });
}

/**
 * Run command without sudo
 */
async function runCommand(command: string): Promise<void> {
  return new Promise((resolve, reject) => {
    console.log(`\n  Running: ${command}\n`);
    
    const parts = command.split(' ');
    const child = spawn(parts[0], parts.slice(1), {
      stdio: 'inherit',
    });
    
    child.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Command failed with exit code ${code}`));
      }
    });
    
    child.on('error', (err) => {
      reject(err);
    });
  });
}


/**
 * Check dependencies and prompt for installation if needed
 */
async function checkDependencies(): Promise<boolean> {
  // Check if qpdf is installed
  if (await isQpdfInstalled()) {
    return true;
  }
  
  console.log('\n' + chalk.yellow('┌────────────────────────────────────────────────────────────┐'));
  console.log(chalk.yellow('│') + chalk.bold('  ⚠  Missing Dependency: qpdf') + '                               ' + chalk.yellow('│'));
  console.log(chalk.yellow('├────────────────────────────────────────────────────────────┤'));
  console.log(chalk.yellow('│') + '  qpdf is required to properly decrypt PDF files.           ' + chalk.yellow('│'));
  console.log(chalk.yellow('│') + '  Without it, the tool will use a fallback method that      ' + chalk.yellow('│'));
  console.log(chalk.yellow('│') + '  converts pages to images (text won\'t be selectable).      ' + chalk.yellow('│'));
  console.log(chalk.yellow('└────────────────────────────────────────────────────────────┘'));
  
  // Detect package manager
  const packageManager = await detectPackageManager();
  
  if (!packageManager) {
    console.log('\n  ' + chalk.red('✗') + ' Could not detect a supported package manager.');
    console.log(`\n  Please install qpdf manually:`);
    console.log(`  ${chalk.cyan('https://qpdf.readthedocs.io/en/stable/installation.html')}`);
    console.log(`  ${chalk.dim('After installing, run this command again.')}\n`);
    
    // Try to open the URL
    const docsUrl = 'https://qpdf.readthedocs.io/en/stable/installation.html';
    const openCmd = process.platform === 'darwin' ? 'open' 
      : process.platform === 'win32' ? 'start' 
      : 'xdg-open';
    
    try {
      await execAsync(`${openCmd} ${docsUrl}`);
    } catch {
      // Silently fail if browser can't be opened
    }
    
    process.exit(1);
  }
  
  console.log(`\n  ${chalk.cyan('›')} Detected package manager: ${chalk.bold(packageManager.name)}`);
  
  const { action } = await inquirer.prompt([
    {
      type: 'rawlist',
      name: 'action',
      message: 'How would you like to proceed?',
      prefix: chalk.cyan('›'),
      choices: [
        {
          name: `Install qpdf now${packageManager.sudoRequired ? chalk.dim(' (requires sudo)') : ''}`,
          value: 'install',
        },
        {
          name: 'Install manually',
          value: 'manual',
        },
      ],
    },
  ]);
  
  if (action === 'manual') {
    const docsUrl = 'https://qpdf.readthedocs.io/en/stable/installation.html';
    console.log(`\n  ${chalk.cyan('›')} Opening: ${chalk.cyan(docsUrl)}`);
    console.log(`  ${chalk.dim('After installing qpdf, run this command again.')}\n`);
    
    // Open URL in default browser
    const openCmd = process.platform === 'darwin' ? 'open' 
      : process.platform === 'win32' ? 'start' 
      : 'xdg-open';
    
    try {
      await execAsync(`${openCmd} ${docsUrl}`);
    } catch {
      console.log(`  Could not open browser. Please visit: ${docsUrl}\n`);
    }
    
    process.exit(0);
  }
  
  // action === 'install'
  try {
    if (packageManager.sudoRequired) {
      await runWithSudo(packageManager.installCmd);
    } else {
      await runCommand(packageManager.installCmd);
    }
    
    // Verify installation
    if (await isQpdfInstalled()) {
      console.log('\n  ' + chalk.green('✓') + ' ' + chalk.bold.green('qpdf installed successfully!') + '\n');
      return true;
    } else {
      console.log('\n  ' + chalk.red('✗') + ' Installation may have failed. qpdf not found.');
      console.log(`\n  Please install manually:`);
      console.log(`  ${chalk.cyan('https://qpdf.readthedocs.io/en/stable/installation.html')}\n`);
      process.exit(1);
    }
  } catch (error) {
    console.log('\n  ' + chalk.red('✗') + ' Installation failed.');
    if (error instanceof Error) {
      console.log(`  ${chalk.dim(error.message)}`);
    }
    console.log(`\n  Please install manually:`);
    console.log(`  ${chalk.cyan('https://qpdf.readthedocs.io/en/stable/installation.html')}\n`);
    process.exit(1);
  }
}

async function processPDF(input: string | undefined, password: string | undefined, output: string | undefined) {
  let inputPath: string;
  let pdfPassword: string;
  let outputPath: string | undefined = output;

  // Interactive mode: prompt for missing information
  if (!input || !password) {
    // Prompt for PDF file with interactive file browser
    if (!input) {
      const selectedFile = await selectPDFFile();
      
      // Validate the selected file
      const validation = await validatePDFFile(selectedFile);
      if (!validation.valid || !validation.resolvedPath) {
        throw new FileNotFoundError(validation.error || `Invalid PDF file: ${selectedFile}`);
      }
      
      inputPath = validation.resolvedPath;
      
      // Show file info
      const fileInfo = await formatFileInfo(validation.resolvedPath);
      if (fileInfo) {
        console.log(`\n  ${chalk.green('✓')} Selected: ${chalk.bold(path.basename(validation.resolvedPath))} ${chalk.dim('(' + fileInfo + ')')}\n`);
      }
    } else {
      // Input provided, validate it
      const validation = await validatePDFFile(input);
      if (!validation.valid || !validation.resolvedPath) {
        throw new FileNotFoundError(validation.error || `Invalid PDF file: ${input}`);
      }
      inputPath = validation.resolvedPath;
    }
    
    // Check if PDF is password-protected
    const protectionCheck = await isPDFPasswordProtected(inputPath);
    
    if (!protectionCheck.isProtected) {
      console.log('\n  ' + chalk.blue('ℹ') + ' This PDF is not password-protected. No unlocking needed.');
      console.log(`  ${chalk.dim('File:')} ${inputPath}\n`);
      process.exit(0);
    }
    
    // Prompt for password
    const passwordAnswer = await inquirer.prompt([
      {
        type: 'password',
        name: 'password',
        message: 'Enter the PDF password:',
        prefix: chalk.cyan('›'),
        mask: '*',
        when: !password,
        validate: (value: string) => {
          if (!value) {
            return chalk.red('Please enter a password');
          }
          return true;
        }
      },
    ]);
    
    // Calculate default output filename
    const inputDir = path.dirname(inputPath);
    const inputBasename = path.basename(inputPath, path.extname(inputPath));
    const inputExt = path.extname(inputPath);
    const defaultOutputPath = path.join(inputDir, `${inputBasename}_unlocked${inputExt}`);
    const defaultOutputName = path.basename(defaultOutputPath);
    
    // Prompt for output file (optional)
    const outputAnswer = await inquirer.prompt([
      {
        type: 'input',
        name: 'outputFile',
        message: 'Enter the output file path:',
        prefix: chalk.cyan('›'),
        default: defaultOutputName,
        when: !output,
      }
    ]);

    pdfPassword = passwordAnswer.password || password!;
    
    // Handle output path
    if (outputAnswer.outputFile && outputAnswer.outputFile !== defaultOutputName) {
      // User provided a custom path
      let customPath = outputAnswer.outputFile;
      
      // Ensure .pdf extension
      if (!customPath.toLowerCase().endsWith('.pdf')) {
        customPath = `${customPath}.pdf`;
      }
      
      outputPath = path.resolve(customPath);
    } else {
      // User accepted default (just pressed Enter or left it as default)
      outputPath = defaultOutputPath;
    }
  } else {
    // Non-interactive mode: use provided arguments
    // Validate the input file
    const validation = await validatePDFFile(input);
    if (!validation.valid || !validation.resolvedPath) {
      throw new FileNotFoundError(validation.error || `Invalid PDF file: ${input}`);
    }
    inputPath = validation.resolvedPath;
    
    // Check if PDF is password-protected
    const protectionCheck = await isPDFPasswordProtected(inputPath);
    
    if (!protectionCheck.isProtected) {
      console.log('\n' + chalk.blue('ℹ') + ' This PDF is not password-protected. No unlocking needed.');
      console.log(`  ${chalk.dim('File:')} ${inputPath}\n`);
      process.exit(0);
    }
    
    pdfPassword = password;
    
    // Determine output path if not provided
    if (!output) {
      const inputDir = path.dirname(inputPath);
      const inputBasename = path.basename(inputPath, path.extname(inputPath));
      const inputExt = path.extname(inputPath);
      outputPath = path.join(inputDir, `${inputBasename}_unlocked${inputExt}`);
    } else {
      outputPath = path.resolve(output);
    }
  }

  // Resolve output path
  if (!outputPath) {
    const inputDir = path.dirname(inputPath);
    const inputBasename = path.basename(inputPath, path.extname(inputPath));
    const inputExt = path.extname(inputPath);
    outputPath = path.join(inputDir, `${inputBasename}_unlocked${inputExt}`);
  } else {
    outputPath = path.resolve(outputPath);
  }

  // Check if output directory exists, create if needed
  const outputDir = path.dirname(outputPath);
  try {
    await fs.access(outputDir);
  } catch {
    await fs.mkdir(outputDir, { recursive: true });
  }

  // Check if output file already exists
  try {
    await fs.access(outputPath);
    console.log(`\n  ${chalk.yellow('⚠')} ${chalk.yellow('Warning:')} Output file already exists. It will be overwritten.`);
    console.log(`  ${chalk.dim(outputPath)}\n`);
  } catch {
    // File doesn't exist, which is fine
  }

  // Remove password
  await removePassword({
    inputPath,
    outputPath,
    password: pdfPassword
  });

  console.log(`\n${chalk.green('✓')} ${chalk.bold.green('Successfully unlocked PDF')}`);
  console.log(`  ${chalk.dim('Input: ')} ${chalk.cyan(path.basename(inputPath))}`);
  console.log(`  ${chalk.dim('Output:')} ${chalk.cyan(path.basename(outputPath))}\n`);
}

program
  .argument('[input]', 'Path to the password-protected PDF file (optional, will prompt if not provided)')
  .argument('[password]', 'Password for the PDF file (optional, will prompt if not provided)')
  .option('-o, --output <path>', 'Output file path (default: input filename with "_unlocked" suffix)')
  .option('--skip-dependency-check', 'Skip the qpdf dependency check')
  .action(async (input: string | undefined, password: string | undefined, options: { output?: string; skipDependencyCheck?: boolean }) => {
    try {
      // Check dependencies first (unless skipped)
      if (!options.skipDependencyCheck) {
        const canProceed = await checkDependencies();
        if (!canProceed) {
          process.exit(1);
        }
      }
      
      await processPDF(input, password, options.output);
    } catch (error) {
      if (error instanceof PDFPasswordError) {
        console.error('\n' + chalk.red('✗') + ' ' + chalk.bold.red('Error:') + ' Incorrect password provided\n');
        process.exit(1);
      } else if (error instanceof PDFCorruptedError) {
        console.error(`\n${chalk.red('✗')} ${chalk.bold.red('Error:')} ${error.message}\n`);
        process.exit(1);
      } else if (error instanceof FileNotFoundError) {
        console.error(`\n${chalk.red('✗')} ${chalk.bold.red('Error:')} ${error.message}\n`);
        process.exit(1);
      } else if (error instanceof Error) {
        console.error(`\n${chalk.red('✗')} ${chalk.bold.red('Error:')} ${error.message}\n`);
        process.exit(1);
      } else {
        console.error('\n' + chalk.red('✗') + ' ' + chalk.bold.red('Error:') + ' An unknown error occurred\n');
        process.exit(1);
      }
    }
  });

// Parse command line arguments
program.parse();
