# Sustainable Transport Syria (STS)

This folder is the whole website. It is plain HTML, CSS and JavaScript with no build step, so publishing means copying the folder to any static host or pushing it to GitHub.

## Pages

- `index.html`: overview and contents.
- `transport-planning.html`, `evolution.html`: the transport planning discipline.
- `mobility.html`, `governance.html`, `planning-standards.html`, `transport-energy.html`: transport characteristics in Syria.
- `strategy.html`, `modes-policy.html`: the six-step roadmap and measures by mode.
- `vision.html`: vision for Damascus, with the catchment map.
- `transport-stats.html`: Syria transport statistics, refreshed every six months.
- `policy-updates.html`: policy and project updates, refreshed every two weeks.
- `routing.html`: catchment explorer for Damascus.
- `download.html`: downloads of the data behind the site.
- `about.html`: about STS.

## Shared files

- `styles.css`, `site.js`, `leaflet.css`, `routing.js`: styling and behaviour.
- `images/`: the AI-generated Damascus visualisations.
- `data/`: the street network (GeoJSON), the statistics tables (CSV), the catchment polygons and the scripts that build the network.
- `data.json`: kept for compatibility with `site.js`; it is empty.

## Licence

Text, charts, tables and images: CC BY 4.0. Code: MIT. Street network and catchment files: ODbL (OpenStreetMap contributors). See `LICENSE.md` and the Downloads page.

## Data sources

The street network is derived from OpenStreetMap, copyright OpenStreetMap contributors, under the Open Database Licence. The statistics tables compile figures from the sources named in each row.
