# Phasmophobia Evidence Tracker

An Electron application for tracking Phasmophobia ghost evidence with full customization capabilities.

## Features

- **Evidence Selection**: Select evidence to filter possible ghosts
- **Ghost Cards**: View ghosts as cards showing their corresponding evidence
- **Ghost Details**: Click on a ghost card to see tips and detailed information
- **Evidence Management**: Add, edit, remove evidence with customizable names and colors
- **Ghost Management**: Add, edit, remove ghosts with customizable names, evidence combinations, and tips
- **15 Color Templates**: Quick color selection from preset color palette
- **Persistent Configuration**: All data stored in JSON files in the Configuration folder

## Installation

1. Make sure you have [Node.js](https://nodejs.org/) installed (v16 or higher recommended)
2. Clone or download this repository
3. Install dependencies:

```bash
npm install
```

## Running the Application

```bash
npm start
```

## Configuration Files

All configuration is stored in the `Configuration` folder:

- `evidence.json` - List of evidence types with names and colors
- `ghosts.json` - List of ghosts with their evidence combinations and tips
- `settings.json` - Application settings (window size, theme)
- `colorTemplates.json` - Color presets for evidence customization

## Usage

### Selecting Evidence
- Click on evidence items in the left panel to select/deselect them
- When multiple evidence are selected, only ghosts with ALL selected evidence are shown
- Click "Clear Selection" to reset

### Viewing Ghost Details
- Click on any ghost card to open a modal with tips and detailed information

### Managing Evidence
- Click "Manage Evidence" button in the header
- Add new evidence with custom name and color
- Edit existing evidence names and colors
- Delete evidence (will also remove from all ghosts)

### Managing Ghosts
- Click "Manage Ghosts" button in the header
- Add new ghosts with custom name, evidence selection, and tips
- Edit existing ghost information
- Delete ghosts

## License

MIT
