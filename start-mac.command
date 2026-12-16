#!/bin/bash
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed yet."
  echo "Opening the download page. Install the LTS version, then double-click this file again."
  open https://nodejs.org
  read -p "Press Enter to close..."
  exit 1
fi
node setup.js
read -p "Press Enter to close..."
