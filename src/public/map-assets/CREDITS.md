# Ресурси 3D-карти «Рельєф України»

Усе в цій папці — готові растри й JSON-описи, які читає `src/map-app.js`. Мережі карта не потребує.

- `heights.png` — висоти (R·256+G−1000 = метри, B = маска суші): Mapzen Terrain Tiles на основі SRTM (NASA/USGS), ~600 м/піксель. Ці ж висоти читає 3D-рельєф картки «Метеоумови» (`src/dashboard-module-weather-3d.js`).
- `relief/*.jpg` — детальні нахили й кривизна рельєфу (~100 м/піксель) для ярів і балок: ті самі Mapzen Terrain Tiles (формат terrarium, рівень 11, AWS Open Data), зібрано `script/map_relief.py`.
- Онлайн-рельєф (не файл у цій папці): з увімкненими HD-знімками карта читає ті самі Mapzen Terrain Tiles (terrarium, рівень 12, ~25 м) з `https://elevation-tiles-prod.s3.amazonaws.com` (AWS Open Data; SRTM — NASA/USGS, громадське надбання; атрибуція — Mapzen, «Terrain Tiles», https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Логіка — `src/map-dem-online-core.js`.
- `sat.jpg`, `r*_sat.jpg`, `q*_sat.jpg`, `*_sat.jpg` у міських пакетах — Esri World Imagery (© Esri, Maxar, Earthstar Geographics, дані користувачів GIS).
- `borders.png`, `coast.json`, `oblasts.json`, `cities.json` — кордони й назви: geoBoundaries та © OpenStreetMap contributors (ODbL). Спрощений контур із `coast.json` також вбудовано в `src/dashboard-module-geo.js` (картка «Карта подій» каталогу модулів; генерує `script/dashboard_geo.py`).
- `oblast-borders.json` — державний кордон і межі областей для 2D-карти дашборда (`src/public/map-borders.js`): geoBoundaries UKR ADM1 (OpenStreetMap, Wambacher; ODbL) і `coast.json`; генерує `script/map_borders.py` з файлу `geoBoundaries-UKR-ADM1_simplified.geojson`.
- `raion-borders.json` — межі 139 районів для контурів тривог шару на 2D-карті дашборда (довантажується з першою тривогою в районі): OCHA COD-AB Ukraine, admin2 (ДНВП «Картографія»; CC BY-IGO, https://data.humdata.org/dataset/cod-ab-ukr); генерує `script/map_borders.py --raions <ukr_admin2.geojson>`.
- `borders.png` (канал лінії зіткнення) і `front_meta.json` — DeepStateMap (знімок на вказану в `front_meta.json` дату; це відкриті дані, у застосунку вони не оновлюються).
- `*_buildings.png`, `cities3d.json`, `villages.json` — висоти будівель, виведені з © OpenStreetMap contributors (ODbL). Пакети нових міст (`kyiv_buildings.png`) генерує `script/map_city.py` з Overpass API; їхні знімки `kyiv_sat.jpg` — Esri World Imagery (як вище).
- `*_roads.png` — осьові лінії вулиць міст 3D (пакети DNR1, `script/map_roads.py`, Overpass API) — © OpenStreetMap contributors (ODbL); `road_asphalt.jpg` — текстура асфальту з розміткою, запечена в Blender (`script/blender/bake_map_facades.py`, `render_road`), CC0-1.0.
- `cover.png`, `*_cover.png` — маски води (R) й лісів (G), растеризовані `script/map_landcover.py` із shapefile Geofabrik «ukraine-latest-free» — © OpenStreetMap contributors (ODbL); `roof_tiles.jpg`, `roof_flat.jpg`, `roof_metal.jpg` — плитки покрівель (`render_roofs`), CC0-1.0; `forest_canopy.jpg` — плитка крон лісу, запечена в Blender (`script/blender/bake_map_facades.py`, `render_forest`), CC0-1.0.
- `fields.png`, `*_fields.png` — маски ріллі з кодом напрямку рядів (`script/map_landcover.py --fields`) — © OpenStreetMap contributors (ODbL); `grass_meadow.jpg` — плитка дерну (`render_grass`), CC0-1.0; `field_rows.jpg` — плитка борозен, запечена в Blender (`render_field`), CC0-1.0.
- `fac_*.jpg` — текстури фасадів, запечені в Blender (`script/blender/bake_map_facades.py`, власна генерація проєкту, CC0-1.0); `facades.json` — розміри плиток і кольори дахів (`script/build-city-prefabs.py`).
- `prefabs/*.glb`, `prefabs/index.json` — 20 еталонних 3D-префабів забудови (10 багатоповерхівок і 10 приватних будинків), процедурно згенерованих `script/build-city-prefabs.py` (CC0-1.0).

Оновлення даних = заміна файлів тут (кожен шар карти перезавантажується незалежно, див. `defLayer` у `map-app.js`); код не змінюється.
