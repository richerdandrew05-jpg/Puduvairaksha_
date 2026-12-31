# Saved street map

`assets/map-offline.json` is the street map that works without internet. `js/offline-map.js` draws it.

To refresh it when roads change:

    pip install pyarrow shapely
    mkdir work && python3 fetch.py work
    python3 build.py work ../../assets/map-offline.json

Then raise the number in `SHELL_CACHE` in `service-worker.js` so phones save the new file. Pass a newer
Overture release as the second argument of `fetch.py` (old releases are removed after about two months).

Data: OpenStreetMap contributors, Open Database License, through the Overture Maps release 2026-12-16.0.
Roads from other sources are left out. The credit on the map must stay. Do not download tiles from
tile.openstreetmap.org for offline use: its policy does not allow it.
