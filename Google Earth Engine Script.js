var studyAreaCenter = ee.Geometry.Point([-63.5, -10.5]);
var studyArea = studyAreaCenter.buffer(27700).bounds();

Map.centerObject(studyArea, 10);
Map.addLayer(studyArea, {color: 'yellow'}, 'Study Area Boundary');

print('Study Area:', studyArea);

var years = [2015, 2017, 2019, 2021, 2023, 2024];
print('Time Periods:', years);

function maskCloudsLandsat(image) {
  var qa = image.select('QA_PIXEL');
  var cloudBit = 1 << 3;
  var cloudShadowBit = 1 << 4;
  var mask = qa.bitwiseAnd(cloudBit).eq(0)
              .and(qa.bitwiseAnd(cloudShadowBit).eq(0));
  return image.updateMask(mask)
              .multiply(0.0000275)
              .add(-0.2);
}

function maskCloudsSentinel(image) {
  var selectedBands = image.select(['B2', 'B3', 'B4', 'B8', 'B11', 'SCL']);
  var scl = selectedBands.select('SCL');

  var mask = scl.neq(3).and(scl.neq(8)).and(scl.neq(9)).and(scl.neq(10)).and(scl.neq(11));
  var masked = selectedBands.select(['B2', 'B3', 'B4', 'B8', 'B11']).updateMask(mask).divide(10000);
  return masked;
}

function addIndicesLandsat(image) {
  var nir = image.select('SR_B5');
  var red = image.select('SR_B4');
  var blue = image.select('SR_B2');
  
  var ndvi = nir.subtract(red).divide(nir.add(red)).rename('NDVI');
  
  var evi = nir.subtract(red)
               .divide(nir.add(red.multiply(6)).subtract(blue.multiply(7.5)).add(1))
               .multiply(2.5)
               .rename('EVI');
  
  var savi = nir.subtract(red)
                .divide(nir.add(red).add(0.5))
                .multiply(1.5)
                .rename('SAVI');
  
  return image.addBands([ndvi, evi, savi]);
}

function addIndicesSentinel(image) {
  var nir = image.select('B8');
  var red = image.select('B4');
  var blue = image.select('B2');
  
  var ndvi = nir.subtract(red).divide(nir.add(red)).rename('NDVI');
  
  var evi = nir.subtract(red)
               .divide(nir.add(red.multiply(6)).subtract(blue.multiply(7.5)).add(1))
               .multiply(2.5)
               .rename('EVI');
  
  var savi = nir.subtract(red)
                .divide(nir.add(red).add(0.5))
                .multiply(1.5)
                .rename('SAVI');
  
  return image.addBands([ndvi, evi, savi]);
}

function addIndicesMODIS(image) {
  var ndvi = image.select('NDVI').multiply(0.0001).rename('NDVI');
  var evi = image.select('EVI').multiply(0.0001).rename('EVI');

  var nir = image.select('sur_refl_b02').multiply(0.0001);
  var red = image.select('sur_refl_b01').multiply(0.0001);
  
  var savi = nir.subtract(red)
                .divide(nir.add(red).add(0.5))
                .multiply(1.5)
                .rename('SAVI');
  var scaledBands = image.select(['sur_refl_b01', 'sur_refl_b02', 'sur_refl_b03'])
                         .multiply(0.0001);
  
  return scaledBands.addBands([ndvi, evi, savi]);
}

print('=== PROCESSING LANDSAT 8 ===');

var landsatClear = {};
var landsatCloudy = {};

years.forEach(function(year) {
  print('Processing Landsat ' + year);
  var clearCollection = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
    .filterBounds(studyArea)
    .filterDate(year + '-01-01', year + '-12-31')
    .filter(ee.Filter.lt('CLOUD_COVER', 10))
    .map(maskCloudsLandsat)
    .map(addIndicesLandsat);
  
  print('  Clear collection size:', clearCollection.size());
  landsatClear[year] = clearCollection.median().clip(studyArea);
  var cloudyCollection = ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
    .filterBounds(studyArea)
    .filterDate(year + '-01-01', year + '-12-31')
    .filter(ee.Filter.gte('CLOUD_COVER', 30))
    .filter(ee.Filter.lte('CLOUD_COVER', 60))
    .map(maskCloudsLandsat)
    .map(addIndicesLandsat);
  
  print('  Cloudy collection size:', cloudyCollection.size());
  landsatCloudy[year] = cloudyCollection.median().clip(studyArea);
});

print('=== PROCESSING SENTINEL-2 ===');
print('Note: Sentinel-2A launched June 23, 2015. Data before this date unavailable.');

var sentinelClear = {};
var sentinelCloudy = {};

years.forEach(function(year) {
  print('Processing Sentinel-2 ' + year);
  var startDate = (year === 2015) ? year + '-06-23' : year + '-01-01';
  var clearCollection = ee.ImageCollection('COPERNICUS/S2_SR')
    .filterBounds(studyArea)
    .filterDate(startDate, year + '-12-31')
    .filter(ee.Filter.lt('CLOUDY_PIXEL_PERCENTAGE', 10))
    .map(maskCloudsSentinel)
    .map(addIndicesSentinel);
  
  print('  Clear collection size:', clearCollection.size());
  sentinelClear[year] = clearCollection.median().clip(studyArea);
  var cloudyCollection = ee.ImageCollection('COPERNICUS/S2_SR')
    .filterBounds(studyArea)
    .filterDate(startDate, year + '-12-31')
    .filter(ee.Filter.gte('CLOUDY_PIXEL_PERCENTAGE', 30))
    .filter(ee.Filter.lte('CLOUDY_PIXEL_PERCENTAGE', 60))
    .map(maskCloudsSentinel)
    .map(addIndicesSentinel);
  
  print('  Cloudy collection size:', cloudyCollection.size());
  sentinelCloudy[year] = cloudyCollection.median().clip(studyArea);
});

print('=== PROCESSING MODIS ===');

var modisClear = {};
var modisCloudy = {};

years.forEach(function(year) {
  print('Processing MODIS ' + year);
  
  var clearCollection = ee.ImageCollection('MODIS/061/MOD13Q1')
    .filterBounds(studyArea)
    .filterDate(year + '-01-01', year + '-12-31')
    .map(function(image) {
      var quality = image.select('SummaryQA');
      var mask = quality.eq(0); 
      return image.updateMask(mask);
    })
    .map(addIndicesMODIS);
  
  print('  Clear collection size:', clearCollection.size());
  modisClear[year] = clearCollection.median().clip(studyArea);
  
  var cloudyCollection = ee.ImageCollection('MODIS/061/MOD13Q1')
    .filterBounds(studyArea)
    .filterDate(year + '-01-01', year + '-12-31')
    .map(function(image) {
      var quality = image.select('SummaryQA');
      var mask = quality.gte(1).and(quality.lte(2)); 
      return image.updateMask(mask);
    })
    .map(addIndicesMODIS);
  
  print('  Cloudy collection size:', cloudyCollection.size());
  modisCloudy[year] = cloudyCollection.median().clip(studyArea);
});

var rgbVisLandsat = {
  bands: ['SR_B4', 'SR_B3', 'SR_B2'],
  min: 0.0,
  max: 0.3,
  gamma: 1.4
};

var rgbVisSentinel = {
  bands: ['B4', 'B3', 'B2'],
  min: 0.0,
  max: 0.3,
  gamma: 1.4
};

var ndviVis = {
  min: -0.1,
  max: 0.8,
  palette: ['blue', 'white', 'green', 'darkgreen']
};

Map.addLayer(landsatClear[2024], rgbVisLandsat, 'Landsat 2024 Clear', false);
Map.addLayer(sentinelClear[2024], rgbVisSentinel, 'Sentinel-2 2024 Clear', false);
Map.addLayer(landsatClear[2024].select('NDVI'), ndviVis, 'NDVI 2024', false);

print('Visualization layers added. Toggle layers to verify data quality.');


print('=== CONFIGURING EXPORTS ===');

years.forEach(function(year) {

  Export.image.toDrive({
    image: landsatClear[year].select(['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'NDVI', 'EVI', 'SAVI']).toFloat(),
    description: 'Landsat_' + year + '_clear',
    folder: 'GEE_Exports/multi_satellite',
    fileNamePrefix: 'landsat_' + year + '_clear',
    region: studyArea,
    scale: 30,
    crs: 'EPSG:4326',
    maxPixels: 1e9,
    fileFormat: 'GeoTIFF'
  });
  
  Export.image.toDrive({
    image: landsatCloudy[year].select(['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'NDVI', 'EVI', 'SAVI']).toFloat(),
    description: 'Landsat_' + year + '_cloudy',
    folder: 'GEE_Exports/multi_satellite',
    fileNamePrefix: 'landsat_' + year + '_cloudy',
    region: studyArea,
    scale: 30,
    crs: 'EPSG:4326',
    maxPixels: 1e9,
    fileFormat: 'GeoTIFF'
  });
});

years.forEach(function(year) {
  var isEarlyYear = (year <= 2017);
  var clearThreshold = isEarlyYear ? 20 : 10;  
  var cloudyMin = isEarlyYear ? 20 : 30;       
  var cloudyMax = isEarlyYear ? 70 : 60;       
  
  Export.image.toDrive({
    image: sentinelClear[year].select(['B2', 'B3', 'B4', 'B8', 'B11', 'NDVI', 'EVI', 'SAVI']).toFloat(),
    description: 'Sentinel2_' + year + '_clear',
    folder: 'GEE_Exports/multi_satellite',
    fileNamePrefix: 'sentinel2_' + year + '_clear',
    region: studyArea,
    scale: 10,
    crs: 'EPSG:4326',
    maxPixels: 1e9,
    fileFormat: 'GeoTIFF'
  });
  
  Export.image.toDrive({
    image: sentinelCloudy[year].select(['B2', 'B3', 'B4', 'B8', 'B11', 'NDVI', 'EVI', 'SAVI']).toFloat(),
    description: 'Sentinel2_' + year + '_cloudy',
    folder: 'GEE_Exports/multi_satellite',
    fileNamePrefix: 'sentinel2_' + year + '_cloudy',
    region: studyArea,
    scale: 10,
    crs: 'EPSG:4326',
    maxPixels: 1e9,
    fileFormat: 'GeoTIFF'
  });
});

years.forEach(function(year) {
  
  Export.image.toDrive({
    image: modisClear[year].select(['sur_refl_b01', 'sur_refl_b02', 'sur_refl_b03', 'NDVI', 'EVI', 'SAVI']).toFloat(),
    description: 'MODIS_' + year + '_clear',
    folder: 'GEE_Exports/multi_satellite',
    fileNamePrefix: 'modis_' + year + '_clear',
    region: studyArea,
    scale: 250,
    crs: 'EPSG:4326',
    maxPixels: 1e9,
    fileFormat: 'GeoTIFF'
  });
  
  Export.image.toDrive({
    image: modisCloudy[year].select(['sur_refl_b01', 'sur_refl_b02', 'sur_refl_b03', 'NDVI', 'EVI', 'SAVI']).toFloat(),
    description: 'MODIS_' + year + '_cloudy',
    folder: 'GEE_Exports/multi_satellite',
    fileNamePrefix: 'modis_' + year + '_cloudy',
    region: studyArea,
    scale: 250,
    crs: 'EPSG:4326',
    maxPixels: 1e9,
    fileFormat: 'GeoTIFF'
  });
});

print('✅ Export tasks configured!');
print('');
print('Total exports: 36 files');
print('  - Landsat 8: 6 years × 2 conditions = 12 files');
print('  - Sentinel-2: 6 years × 2 conditions = 12 files');
print('  - MODIS: 6 years × 2 conditions = 12 files');
print('');
print('📁 Destination: Google Drive/GEE_Exports/multi_satellite/');
print('⏱️ Expected time: 5-10 minutes per file');
print('💾 Total size: ~300-500 MB');
print('');
print('Next steps:');
print('1. Go to Tasks tab (right panel)');
print('2. Click RUN for each export task');
print('3. Wait for all exports to complete');
print('4. Use files in Google Colab notebook');