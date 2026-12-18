# RackMap

Browser app for documenting network closets: sites, racks, devices and cabling, with a 3D view and 2D rack elevations.

## Run
No build step. Serve the folder with any static web server:

    cd rackmap && python3 -m http.server 8080
    # open http://localhost:8080

(Opening `index.html` directly from disk won't work: browsers block ES modules on `file://`.)
Can be hosted on any static host (IIS, nginx, SharePoint/Teams site, GitHub Pages, Firebase Hosting…).

## Features
- **Sites → racks → devices**, with rack height, room, and floor position/orientation for the 3D layout
- **3D view**: orbit/zoom/pan the room, click a device to inspect it, double-click to edit
- **Elevation**: front and rear views; click an empty U to add a device, drag a device to move it; overlap checks; print
- **Devices**: type, U position/height, front/rear/full-depth, make, model, serial, asset tag, management IP, ports, power, status, notes
- **Connections**: port-to-port cabling with cable ID, colour, length, notes; double-booked port detection
- **Inventory**: sortable and filterable table, CSV export
- **Global search** across all sites (names, IPs, serials, models, asset tags)
- **Per-rack stats**: U used/free, estimated power draw, device counts by type
- **Backup**: export or import everything as JSON

## Data
Data is stored in the browser's localStorage. It is per-browser and per-machine, so use **Export** for backups and to move data between machines. A shared multi-user backend is not included.
