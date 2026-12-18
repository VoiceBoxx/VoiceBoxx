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

## Shared database & sign-in (Supabase)
RackMap stores data in a Supabase project (connection details in `config.js`; schema in `supabase/schema.sql`).

- **Accounts**: email + password sign-up, email confirmation, password reset.
- **Teams**: each team has its own sites, racks, devices and connections. A user can belong to several teams and switch between them in the top bar.
- **Roles**: *owner* (manage members, rename/delete team), *editor* (change documentation), *viewer* (read-only). Enforced by row-level security in the database, not only in the app.
- **Invites**: an owner invites an email address under **Team**. When that person signs up or signs in with that address, they join automatically.
- **Live updates**: changes by teammates appear within a second or two.
- **Migrating local data**: the first time you open an empty team, RackMap offers to copy any data saved in that browser from local-only mode. You can also **Import** a JSON backup into a team.

### One-time Supabase setup (dashboard)
In Supabase → Authentication → URL Configuration, set **Site URL** to the address where you host RackMap
(e.g. `https://rackmap.yourcompany.com/`) and add it under **Redirect URLs**. Confirmation and password-reset emails link there.
Supabase's built-in email sender is rate-limited and meant for testing; for real use, configure your own SMTP under Authentication → Emails.

Blank out `config.js` to run in local-only mode (data in the browser's localStorage).

## Deploying to Cloudflare
Live at https://rackmap.byronsmuzik.workers.dev (Cloudflare Worker `rackmap`).

- **From this machine:** `node scripts/build-worker.mjs && npx wrangler deploy -c wrangler.inline.jsonc`
  (bundles the files into the Worker; needs `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`).
- **From GitHub (Workers Builds):** connect the repo in the Cloudflare dashboard; it uses `wrangler.jsonc`, which serves `rackmap/` as static assets.
