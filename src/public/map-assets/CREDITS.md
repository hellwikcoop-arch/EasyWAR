# Ресурси 3D-карти «Рельєф України»

Усе в цій папці — готові растри й JSON-описи, які читає `src/map-app.js`. Мережі карта не потребує.

- `heights.png` — висоти (R·256+G−1000 = метри, B = маска суші): Mapzen Terrain Tiles на основі SRTM (NASA/USGS), ~600 м/піксель. Ці ж висоти читає 3D-рельєф картки «Метеоумови» (`src/dashboard-module-weather-3d.js`).
- `sat.jpg`, `r*_sat.jpg`, `q*_sat.jpg`, `*_sat.jpg` у міських пакетах — Esri World Imagery (© Esri, Maxar, Earthstar Geographics, дані користувачів GIS).
- `borders.png`, `coast.json`, `oblasts.json`, `cities.json` — кордони й назви: geoBoundaries та © OpenStreetMap contributors (ODbL). Спрощений контур із `coast.json` також вбудовано в `src/dashboard-module-geo.js` (картка «Карта подій» каталогу модулів; генерує `script/dashboard_geo.py`).
- `borders.png` (канал лінії зіткнення) і `front_meta.json` — DeepStateMap (знімок на вказану в `front_meta.json` дату; це відкриті дані, у застосунку вони не оновлюються).
- `*_buildings.png`, `cities3d.json`, `villages.json` — висоти будівель, виведені з © OpenStreetMap contributors (ODbL).
- `*_roads.png` — осьові лінії вулиць міст 3D (пакети DNR1, `script/map_roads.py`, Overpass API) — © OpenStreetMap contributors (ODbL); `road_asphalt.jpg` — текстура асфальту з розміткою, запечена в Blender (`script/blender/bake_map_facades.py`, `render_road`), CC0-1.0.
- `cover.png`, `*_cover.png` — маски води (R) й лісів (G), растеризовані `script/map_landcover.py` із shapefile Geofabrik «ukraine-latest-free» — © OpenStreetMap contributors (ODbL); `roof_tiles.jpg`, `roof_flat.jpg`, `roof_metal.jpg` — плитки покрівель (`render_roofs`), CC0-1.0; `forest_canopy.jpg` — плитка крон лісу, запечена в Blender (`script/blender/bake_map_facades.py`, `render_forest`), CC0-1.0.
- `fields.png`, `*_fields.png` — маски ріллі з кодом напрямку рядів (`script/map_landcover.py --fields`) — © OpenStreetMap contributors (ODbL); `field_rows.jpg` — плитка борозен, запечена в Blender (`render_field`), CC0-1.0.
- `fac_*.jpg` — текстури фасадів, запечені в Blender (`script/blender/bake_map_facades.py`, власна генерація проєкту, CC0-1.0); `facades.json` — розміри плиток і кольори дахів (`script/build-city-prefabs.py`).
- `prefabs/*.glb`, `prefabs/index.json` — 20 еталонних 3D-префабів забудови (10 багатоповерхівок і 10 приватних будинків), процедурно згенерованих `script/build-city-prefabs.py` (CC0-1.0).

Оновлення даних = заміна файлів тут (кожен шар карти перезавантажується незалежно, див. `defLayer` у `map-app.js`); код не змінюється.
