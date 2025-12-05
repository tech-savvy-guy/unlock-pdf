# unlock-pdf

A powerful command-line tool for removing password protection from PDF files.

![unlock-pdf-overview](https://raw.githubusercontent.com/tech-savvy-guy/unlock-pdf/main/unlock-pdf.png)

## Features

- Remove passwords from password-protected PDF files
- Interactive CLI with file browser
- Automatic dependency detection and installation
- Cross-platform support (Linux, macOS, Windows)
- Comprehensive error handling
- Preserves PDF quality and text selectability

## Prerequisites

This tool requires `qpdf` to be installed on your system. The CLI will automatically detect if `qpdf` is missing and offer to install it for you using your system's package manager.

### Manual Installation of qpdf

If you prefer to install `qpdf` manually:

**Linux (Debian/Ubuntu):**
```bash
sudo apt-get install qpdf
```

**macOS (Homebrew):**
```bash
brew install qpdf
```

**Windows (Chocolatey):**
```bash
choco install qpdf
```

**Windows (winget):**
```bash
winget install qpdf.qpdf
```

For more installation options, visit: https://qpdf.readthedocs.io/en/stable/installation.html

## Installation

Install globally to use the command-line tool:

```bash
npm install -g unlock-pdf
```

Or with pnpm:

```bash
pnpm add -g unlock-pdf
```

## Usage

### Command Line Interface

#### Interactive Mode

Simply run the command without arguments for an interactive experience:

```bash
unlock-pdf
```

This will:
1. Open an interactive file browser to select your PDF
2. Check if the PDF is password-protected
3. Prompt for the password
4. Ask for the output file path (with a default suggestion)
5. Unlock the PDF and save it

#### Non-Interactive Mode

Provide all arguments directly:

```bash
unlock-pdf <input-file> <password> [options]
```

**Examples:**

```bash
# Unlock a PDF with default output name
unlock-pdf document.pdf myPassword123

# Specify custom output path
unlock-pdf document.pdf myPassword123 -o unlocked.pdf

# Using full paths
unlock-pdf /path/to/document.pdf myPassword123 -o /path/to/output.pdf
```

#### Options

- `-o, --output <path>` - Specify the output file path (default: adds "_unlocked" suffix to input filename)
- `--skip-dependency-check` - Skip the qpdf dependency check (not recommended)
- `-V, --version` - Output the version number
- `-h, --help` - Display help information

## How It Works

This tool uses `qpdf`, a powerful command-line program for PDF manipulation. When you provide a password-protected PDF:

1. The tool validates the input file
2. Checks if the PDF is password-protected
3. Uses `qpdf` with the provided password to decrypt the PDF
4. Saves the unlocked PDF to the specified output path

The original PDF quality, formatting, and text selectability are preserved.
