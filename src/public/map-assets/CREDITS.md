# Ресурси 3D-карти «Рельєф України»

Усе в цій папці — готові растри й JSON-описи, які читає `src/map-app.js`. Мережі карта не потребує.

- `heights.png` — висоти (R·256+G−1000 = метри, B = маска суші): Mapzen Terrain Tiles на основі SRTM (NASA/USGS), ~600 м/піксель. Ці ж висоти читає 3D-рельєф картки «Метеоумови» (`src/dashboard-module-weather-3d.js`).
- `sat.jpg`, `r*_sat.jpg`, `q*_sat.jpg`, `*_sat.jpg` у міських пакетах — Esri World Imagery (© Esri, Maxar, Earthstar Geographics, дані користувачів GIS).
- `borders.png`, `coast.json`, `oblasts.json`, `cities.json` — кордони й назви: geoBoundaries та © OpenStreetMap contributors (ODbL). Спрощений контур із `coast.json` також вбудовано в `src/dashboard-module-geo.js` (картка «Карта подій» каталогу модулів; генерує `script/dashboard_geo.py`).
- `oblast-borders.json` — державний кордон і межі областей для 2D-карти дашборда (`src/public/map-borders.js`): geoBoundaries UKR ADM1 (OpenStreetMap, Wambacher; ODbL) і `coast.json`; генерує `script/map_borders.py` з файлу `geoBoundaries-UKR-ADM1_simplified.geojson`.
- `raion-borders.json` — межі 139 районів для контурів тривог шару на 2D-карті дашборда (довантажується з першою тривогою в районі): OCHA COD-AB Ukraine, admin2 (ДНВП «Картографія»; CC BY-IGO, https://data.humdata.org/dataset/cod-ab-ukr); генерує `script/map_borders.py --raions <ukr_admin2.geojson>`.
- `borders.png` (канал лінії зіткнення) і `front_meta.json` — DeepStateMap (знімок на вказану в `front_meta.json` дату; це відкриті дані, у застосунку вони не оновлюються).
- `*_buildings.png`, `cities3d.json`, `villages.json` — висоти будівель, виведені з © OpenStreetMap contributors (ODbL).
- `fac_*.jpg`, `facades.json` — процедурно згенеровані текстури фасадів (`script/build-city-prefabs.py`, власна генерація проєкту, CC0-1.0).
- `prefabs/*.glb`, `prefabs/index.json` — 20 еталонних 3D-префабів забудови (10 багатоповерхівок і 10 приватних будинків), процедурно згенерованих `script/build-city-prefabs.py` (CC0-1.0).

Оновлення даних = заміна файлів тут (кожен шар карти перезавантажується незалежно, див. `defLayer` у `map-app.js`); код не змінюється.
