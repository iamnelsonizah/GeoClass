import logging
from concurrent.futures import ThreadPoolExecutor
from typing import Dict, Any, List, Tuple, Optional
import ee

logger = logging.getLogger(__name__)

# Colors matching the classes
# Class IDs mapping:
# 0: Water -> #419BDF (Blue)
# 1: Trees/Forest -> #397D49 (Dark Green)
# 2: Grass/Vegetation -> #88B053 (Light Green)
# 3: Flooded Vegetation/Wetland -> #7A87C6 (Purple)
# 4: Crops/Agriculture -> #E49635 (Orange)
# 5: Shrub & Scrub -> #DFC35A (Yellow)
# 6: Built-up/Urban -> #C4281B (Red)
# 7: Bare Land/Desert -> #A59B8F (Tan/Sand)
# 8: Snow/Ice -> #B39FE1 (Light Blue/Lavender)

LULC_PALETTE = [
    '419BDF',  # 0: Water
    '397D49',  # 1: Trees/Forest
    '88B053',  # 2: Grass/Vegetation
    '7A87C6',  # 3: Flooded Veg/Wetland
    'E49635',  # 4: Crops/Agriculture
    'DFC35A',  # 5: Shrub & Scrub
    'C4281B',  # 6: Built-up/Urban
    'A59B8F',  # 7: Bare Land/Desert
    'B39FE1'   # 8: Snow/Ice
]

LULC_CLASSES = {
    0: "Water",
    1: "Forest",
    2: "Grass",
    3: "Wetland",
    4: "Agriculture",
    5: "Shrub",
    6: "Urban",
    7: "Bare Land",
    8: "Snow/Ice"
}

CLASS_NAME_TO_ID = {v.lower(): k for k, v in LULC_CLASSES.items()}
CLASS_NAME_TO_ID.update({
    "water": 0,
    "water body": 0,
    "lake": 0,
    "river": 0,
    "ocean": 0,
    "forest": 1,
    "trees": 1,
    "woodland": 1,
    "grass": 2,
    "grassland": 2,
    "vegetation": 2,
    "pasture": 2,
    "meadow": 2,
    "wetland": 3,
    "marsh": 3,
    "swamp": 3,
    "flooded vegetation": 3,
    "flooded": 3,
    "crops": 4,
    "cropland": 4,
    "agriculture": 4,
    "farmland": 4,
    "shrub": 5,
    "scrub": 5,
    "shrubland": 5,
    "built": 6,
    "built-up": 6,
    "builtup": 6,
    "building": 6,
    "settlement": 6,
    "infrastructure": 6,
    "urban": 6,
    "bare": 7,
    "bare land": 7,
    "bare ground": 7,
    "sand": 7,
    "soil": 7,
    "rock": 7,
    "barren": 7,
    "ice": 8,
    "snow": 8,
    "snow/ice": 8
})

def parse_custom_training_fc(custom_geojson: Dict[str, Any]) -> Tuple[Optional[ee.FeatureCollection], int]:
    """
    Parses a user-supplied GeoJSON FeatureCollection containing ground-truth training points
    or polygons into an Earth Engine FeatureCollection with an integer 'label' property.
    """
    raw_features = custom_geojson.get("features", [])
    if not raw_features:
        return None, 0

    ee_features = []
    for feat in raw_features:
        geom = feat.get("geometry")
        props = feat.get("properties", {})
        if not geom:
            continue

        label_val = props.get("label")
        if label_val is None:
            label_val = props.get("class_id") or props.get("class") or props.get("target")
        if label_val is None and "class_name" in props:
            label_val = CLASS_NAME_TO_ID.get(str(props["class_name"]).lower().strip())
        elif isinstance(label_val, str):
            clean_str = label_val.lower().strip()
            if clean_str in CLASS_NAME_TO_ID:
                label_val = CLASS_NAME_TO_ID[clean_str]
            else:
                try:
                    label_val = int(label_val)
                except (ValueError, TypeError):
                    label_val = None
        else:
            try:
                label_val = int(label_val)
            except (ValueError, TypeError):
                label_val = None

        if label_val is None:
            continue

        g_type = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            continue

        try:
            if g_type == "Point":
                ee_geom = ee.Geometry.Point(coords)
            elif g_type == "Polygon":
                ee_geom = ee.Geometry.Polygon(coords)
            elif g_type == "MultiPolygon":
                ee_geom = ee.Geometry.MultiPolygon(coords)
            else:
                continue
            ee_features.append(ee.Feature(ee_geom, {"label": int(label_val)}))
        except Exception as err:
            logger.warning(f"Skipping malformed training feature: {err}")

    if not ee_features:
        return None, 0

    return ee.FeatureCollection(ee_features), len(ee_features)

# ---------------------------------------------------------------------------
# Shared classification pipeline
# ---------------------------------------------------------------------------

SINGLE_CLASS_MESSAGE = (
    "Single Land Cover Class Detected: The selected Area of Interest contains only one uniform land cover class. "
    "Machine learning classifiers require at least two contrasting classes (e.g. vegetation, water, urban, or bare land) "
    "to calculate decision boundaries. Please expand your Area of Interest to include surrounding terrain or different landscape features."
)

# Confidence is drawn on this ramp: brown = the trees disagree, teal = they agree.
CONFIDENCE_PALETTE = ['8C510A', 'D8B365', 'F6E8C3', 'C7EAE5', '5AB4AC', '01665E']
CONFIDENCE_VIS = {'min': 0.3, 'max': 1.0, 'palette': CONFIDENCE_PALETTE}

# Every corrected spot is worth this many copies of its pixels in training, so a
# handful of clicks is not drowned out by ~150 automatic samples per class.
CORRECTION_WEIGHT = 4
MAX_CORRECTIONS = 200


def choose_scale(area_ha: float, sensor: str = "sentinel_2") -> int:
    """Analysis pixel size in metres. Coarser for big areas so Earth Engine stays within memory."""
    if area_ha > 100000:
        return 60
    if area_ha > 30000:
        return 30
    base = 20 if area_ha > 10000 else 10
    return max(base, 30) if sensor == "landsat" else base


def _aoi_area_ha(aoi: ee.Geometry) -> float:
    try:
        return float(aoi.area(maxError=1).divide(10000).getInfo())
    except Exception as e:
        logger.warning(f"Could not calculate area, defaulting to the finest scale: {e}")
        return 0.0


def _build_features(composite: ee.Image, sensor: str, texture: bool, sar_composite: Optional[ee.Image],
                    embeddings: Optional[ee.Image] = None) -> ee.Image:
    """Bands and indices the classifier learns from. `texture` adds neighbourhood features."""
    if sensor == "landsat":
        bands = ['SR_B2', 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6', 'SR_B7']
        green, red, nir, swir = 'SR_B3', 'SR_B4', 'SR_B5', 'SR_B6'
    else:
        bands = ['B2', 'B3', 'B4', 'B8', 'B11', 'B12']
        green, red, nir, swir = 'B3', 'B4', 'B8', 'B11'

    ndvi = composite.normalizedDifference([nir, red]).rename('NDVI')
    ndwi = composite.normalizedDifference([green, nir]).rename('NDWI')
    features = composite.select(bands).addBands([ndvi, ndwi])

    if texture:
        blur = ee.Kernel.gaussian(radius=3, sigma=1.5)
        features = features.addBands([
            composite.normalizedDifference([swir, nir]).rename('NDBI'),
            composite.normalizedDifference([green, swir]).rename('MNDWI'),
            composite.select(nir).convolve(blur).rename('NIR_smooth'),
            ndvi.convolve(blur).rename('NDVI_smooth'),
            composite.select(red).convolve(ee.Kernel.laplacian8(1)).rename('Edge_gradient'),
        ])

    if sar_composite is not None:
        features = features.addBands(sar_composite.select(['VV', 'VH', 'VV_VH_ratio']))
    if embeddings is not None:
        features = features.addBands(embeddings)
    return features


# A class the two maps never agree on keeps this many of Dynamic World's surest pixels,
# so it can still appear on the map.
MIN_AGREED = 20


def _automatic_samples(features: ee.Image, labels: ee.Image, second_opinion: Optional[ee.Image], certainty: Optional[ee.Image],
                       aoi: ee.Geometry, per_class: int, scale: int) -> ee.FeatureCollection:
    """
    Training pixels labelled by Dynamic World, equally many per class. Its labels are often
    wrong, so with a `second_opinion` map only pixels where both agree are used.
    """
    label = labels.select('label').toInt()
    region = dict(region=aoi, scale=scale, projection='EPSG:4326', geometries=True, tileScale=2)
    if second_opinion is None:
        return features.addBands(label).stratifiedSample(numPoints=per_class, classBand='label', **region)

    # Strata 0-8 are agreed pixels; 10-18 are the same classes where only Dynamic World says so
    stratum = label.add(second_opinion.unmask(-1).neq(label).multiply(10)).toInt().rename('stratum')
    ids = list(LULC_CLASSES)
    drawn = features.addBands([label, certainty.rename('certainty'), stratum]).stratifiedSample(
        numPoints=per_class, classBand='stratum', classValues=ids + [i + 10 for i in ids],
        classPoints=[per_class] * len(ids) + [min(per_class, 60)] * len(ids), **region)
    agreed = drawn.filter(ee.Filter.lt('stratum', 10))

    def surest(class_id: int) -> ee.FeatureCollection:
        enough = agreed.filter(ee.Filter.eq('label', class_id)).size().gte(MIN_AGREED)
        rest = drawn.filter(ee.Filter.eq('stratum', class_id + 10)).sort('certainty', False)
        return ee.FeatureCollection(ee.Algorithms.If(enough, ee.FeatureCollection([]), rest.limit(MIN_AGREED)))

    for class_id in ids:
        agreed = agreed.merge(surest(class_id))
    return agreed


def clean_corrections(corrections: Optional[List[Dict[str, Any]]]) -> List[Dict[str, Any]]:
    """Keeps usable corrections ({lng, lat, class_id}); a later click on the same spot replaces the earlier one."""
    by_spot: Dict[Tuple[float, float], Dict[str, Any]] = {}
    for c in corrections or []:
        try:
            lng, lat, cid = float(c["lng"]), float(c["lat"]), int(c["class_id"])
        except (KeyError, TypeError, ValueError):
            continue
        if cid in LULC_CLASSES and -180 <= lng <= 180 and -90 <= lat <= 90:
            by_spot[(round(lng, 5), round(lat, 5))] = {"lng": lng, "lat": lat, "class_id": cid}
    if len(by_spot) > MAX_CORRECTIONS:
        raise ValueError(f"Too many corrections ({len(by_spot)}). The limit is {MAX_CORRECTIONS}.")
    return list(by_spot.values())


def _apply_corrections(samples: ee.FeatureCollection, features: ee.Image, corrections: List[Dict[str, Any]], scale: int) -> ee.FeatureCollection:
    """
    Adds the user's corrected spots to the automatic training samples. Automatic samples
    close to a spot that say something else are dropped, since the user has overruled them.
    """
    by_class: Dict[int, List[List[float]]] = {}
    for c in corrections:
        by_class.setdefault(c["class_id"], []).append([c["lng"], c["lat"]])

    for class_id, points in by_class.items():
        near = ee.Geometry.MultiPoint(points).buffer(scale * 10, scale)
        samples = samples.filter(ee.Filter.Not(ee.Filter.And(
            ee.Filter.bounds(near), ee.Filter.neq('label', class_id)
        )))

    spots = ee.FeatureCollection([
        ee.Feature(ee.Geometry.Point([c["lng"], c["lat"]]).buffer(scale * 1.5), {"label": c["class_id"]})
        for c in corrections
    ])
    corrected = features.sampleRegions(collection=spots, properties=['label'], scale=scale, geometries=True)
    for _ in range(CORRECTION_WEIGHT):
        samples = samples.merge(corrected)
    # Sampled and typed-in labels arrive as different number types; the trainer needs one
    return samples.map(lambda f: f.set('label', ee.Number(f.get('label')).toInt()))


def _area_report(classified: ee.Image, aoi: ee.Geometry, scale: int, confidence: Optional[ee.Image] = None) -> Dict[str, Any]:
    """
    Server-side request for hectares per class and, when there is a confidence band, its
    area-weighted mean per class and area per 10-point band. True pixel areas are summed
    (ee.Image.pixelArea), so hectares stay right away from the equator.
    """
    label = classified.select('label').toInt()
    area = ee.Image.pixelArea().divide(10000).updateMask(label.mask())
    conf = confidence if confidence is not None else ee.Image.constant(0)
    region = dict(geometry=aoi, scale=scale, maxPixels=1e10, bestEffort=True, tileScale=2)

    report = {
        "classes": area.addBands(ee.Image.constant(1)).addBands(area.multiply(conf.unmask(0))).addBands(label)
            .reduceRegion(reducer=ee.Reducer.sum().repeat(3).group(groupField=3, groupName='label'), **region).get('groups')
    }
    if confidence is not None:
        bin_index = conf.multiply(10).floor().min(9).toInt()
        report["bins"] = (
            area.addBands(bin_index)
            .reduceRegion(reducer=ee.Reducer.sum().group(groupField=1, groupName='bin'), **region).get('groups')
        )
    return report


def _format_area_report(raw: Dict[str, Any], scale: int) -> Dict[str, Any]:
    """Turns the Earth Engine reply for `_area_report` into the shape the API returns."""
    groups = raw.get("classes") or []
    total = sum(g["sum"][0] for g in groups)
    if total <= 0:
        raise ValueError(
            "No classified pixels came back for this area. There may be no cloud-free imagery in the "
            "chosen dates; try a longer date range or allow more cloud."
        )

    classes, conf_by_class, conf_sum = {}, {}, 0.0
    for g in sorted(groups, key=lambda g: -g["sum"][0]):
        area_ha, pixels, weighted = g["sum"]
        class_id = int(g["label"])
        name = LULC_CLASSES.get(class_id, f"Class {class_id}")
        classes[name] = {
            "id": class_id,
            "area_ha": round(area_ha, 2),
            "pixel_count": int(round(pixels)),
            "percentage": round(area_ha / total * 100.0, 2),
        }
        conf_by_class[name] = round(weighted / area_ha * 100.0, 1) if area_ha else None
        conf_sum += weighted

    result: Dict[str, Any] = {"classes": classes, "total_area_ha": round(total, 2), "scale_m": scale}

    if raw.get("bins") is not None:
        bins = [0.0] * 10
        for b in raw["bins"]:
            bins[int(b["bin"])] += b["sum"]
        binned = sum(bins) or 1.0
        result["confidence"] = {
            "mean": round(conf_sum / total * 100.0, 1),
            "by_class": conf_by_class,
            # hectares whose confidence falls in 0-10%, 10-20% ... 90-100%
            "histogram_ha": [round(b, 2) for b in bins],
            "below_50_pct": round(sum(bins[:5]) / binned * 100.0, 1),
            "below_60_pct": round(sum(bins[:6]) / binned * 100.0, 1),
        }
    return result


def _custom_samples(features: ee.Image, custom_geojson: Optional[Dict[str, Any]], scale: int) -> Tuple[Optional[ee.FeatureCollection], int]:
    if not custom_geojson:
        return None, 0
    fc, count = parse_custom_training_fc(custom_geojson)
    if not fc or count == 0:
        return None, 0
    sampled = features.sampleRegions(collection=fc, properties=['label'], scale=scale, geometries=True, tileScale=4)
    size = sampled.size().getInfo()
    if size == 0:
        raise ValueError("None of your training samples fall on usable imagery inside this area. Check their location, or remove them to use the automatic samples.")
    return sampled, size


def _run_classification(
    composite: ee.Image,
    label_composite: ee.Image,
    aoi: ee.Geometry,
    num_trees: int,
    sample_points: int,
    sar_composite: Optional[ee.Image],
    sensor: str,
    custom_training_geojson: Optional[Dict[str, Any]],
    corrections: Optional[List[Dict[str, Any]]],
    texture: bool,
    with_stats: bool = True,
    second_opinion: Optional[ee.Image] = None,
    certainty: Optional[ee.Image] = None,
    embeddings: Optional[ee.Image] = None,
) -> Tuple[ee.Image, Dict[str, Any]]:
    corrections = clean_corrections(corrections)
    scale = choose_scale(_aoi_area_ha(aoi), sensor)
    features = _build_features(composite, sensor, texture, sar_composite, embeddings)

    # Training samples: the user's own, or a balanced draw from the reference maps
    samples, custom_count = _custom_samples(features, custom_training_geojson, scale)
    source = "custom_field_samples" if samples is not None else "agreed_maps" if second_opinion is not None else "dynamic_world_stratified"
    if samples is None:
        samples = _automatic_samples(features, label_composite, second_opinion, certainty, aoi, sample_points, scale)

    # A fifth of the samples is kept aside to test the model on pixels it has not seen.
    split = samples.randomColumn('split', 7)
    training = samples
    held_out = split.filter(ee.Filter.gte('split', 0.8))
    tuning = split.filter(ee.Filter.lt('split', 0.8))
    if corrections:
        training = _apply_corrections(training, features, corrections, scale)

    counts = ee.Dictionary(training.aggregate_histogram('label')).getInfo()
    if not counts:
        raise ValueError(
            "Could not extract any training samples within the Area of Interest. There may be no "
            "cloud-free imagery in the chosen dates; try a longer date range or allow more cloud."
        )
    if len(counts) < 2:
        raise ValueError(SINGLE_CLASS_MESSAGE)

    names = features.bandNames()

    def forest() -> ee.Classifier:
        if texture:
            return ee.Classifier.smileRandomForest(numberOfTrees=max(num_trees, 120), minLeafPopulation=2, bagFraction=0.7)
        return ee.Classifier.smileRandomForest(numberOfTrees=num_trees)

    model = forest().train(features=training, classProperty='label', inputProperties=names)
    raw_label = features.classify(model).rename('label')
    # Per-pixel share of the vote won by the leading class
    confidence = (
        features.classify(model.setOutputMode('MULTIPROBABILITY'))
        .arrayReduce(ee.Reducer.max(), [0]).arrayGet([0]).rename('confidence')
    )

    classified = raw_label
    if texture:
        # Clean up isolated pixels. Where that overrules the model, its confidence in the
        # new label can be at most what the leading class left over.
        classified = raw_label.focal_mode(radius=1.5, kernelType='circle').rename('label').updateMask(raw_label.mask())
        confidence = confidence.where(classified.neq(raw_label), confidence.min(ee.Image(1).subtract(confidence)))

    meta: Dict[str, Any] = {
        "confidence_image": confidence,
        "training_source": source,
        "sample_count": int(sum(counts.values())) if not corrections else None,
        "corrections_used": len(corrections),
    }
    if not with_stats:
        return classified, meta

    request = _area_report(classified, aoi, scale, confidence)
    request["samples"] = samples.size()
    if corrections:
        spots = ee.FeatureCollection([
            ee.Feature(ee.Geometry.Point([c["lng"], c["lat"]]), {"want": c["class_id"]}) for c in corrections
        ])
        request["spots"] = classified.reduceRegions(collection=spots, reducer=ee.Reducer.first().setOutputs(['got']), scale=scale) \
            .filter(ee.Filter.notNull(['got'])).filter(ee.Filter.equals(leftField='want', rightField='got')).size()

    def held_out_check() -> Dict[str, Any]:
        """
        Accuracy on the samples kept aside. Its own request, because a tiny sample can
        leave that part empty and this should cost the figure, not the map.
        """
        try:
            tested = held_out.classify(forest().train(features=tuning, classProperty='label', inputProperties=names))
            return ee.Dictionary({"n": held_out.size(), "accuracy": tested.errorMatrix('label', 'classification').accuracy()}).getInfo()
        except Exception as e:
            logger.warning(f"Held-out accuracy unavailable: {e}")
            return {"n": 0}

    with ThreadPoolExecutor(max_workers=2) as pool:
        check_job = pool.submit(held_out_check)
        raw = ee.Dictionary(request).getInfo()
        check = check_job.result()

    meta.update(_format_area_report(raw, scale))
    meta["sample_count"] = int(raw["samples"])
    if corrections:
        meta["corrections_matched"] = int(raw["spots"])
    enough = check["n"] >= 20
    meta["validation_accuracy"] = round(float(check["accuracy"]) * 100.0, 1) if enough else None
    meta["validation_samples"] = int(check["n"]) if enough else None

    return classified, meta


def train_and_classify_gee(
    s2_composite: ee.Image,
    label_composite: ee.Image,
    aoi: ee.Geometry,
    num_trees: int = 100,
    sample_points: int = 150,
    sar_composite: Optional[ee.Image] = None,
    sensor: str = "sentinel_2",
    custom_training_geojson: Optional[Dict[str, Any]] = None,
    corrections: Optional[List[Dict[str, Any]]] = None,
    with_stats: bool = True,
    second_opinion: Optional[ee.Image] = None,
    certainty: Optional[ee.Image] = None,
    embeddings: Optional[ee.Image] = None,
) -> Tuple[ee.Image, Dict[str, Any]]:
    """Random Forest on spectral bands and indices, trained inside the area."""
    return _run_classification(
        s2_composite, label_composite, aoi, num_trees, sample_points, sar_composite, sensor,
        custom_training_geojson, corrections, texture=False, with_stats=with_stats,
        second_opinion=second_opinion, certainty=certainty, embeddings=embeddings,
    )


def train_and_classify_deep_learning_gee(
    s2_composite: ee.Image,
    label_composite: ee.Image,
    aoi: ee.Geometry,
    num_trees: int = 150,
    sample_points: int = 200,
    sar_composite: Optional[ee.Image] = None,
    sensor: str = "sentinel_2",
    custom_training_geojson: Optional[Dict[str, Any]] = None,
    corrections: Optional[List[Dict[str, Any]]] = None,
    with_stats: bool = True,
    second_opinion: Optional[ee.Image] = None,
    certainty: Optional[ee.Image] = None,
    embeddings: Optional[ee.Image] = None,
) -> Tuple[ee.Image, Dict[str, Any]]:
    """
    Random Forest with neighbourhood texture features and a majority filter. The name is
    historical (it is the API's 'deep_learning' option); no neural network is involved.
    """
    return _run_classification(
        s2_composite, label_composite, aoi, num_trees, sample_points, sar_composite, sensor,
        custom_training_geojson, corrections, texture=True, with_stats=with_stats,
        second_opinion=second_opinion, certainty=certainty, embeddings=embeddings,
    )


def get_precomputed_statistics(label_image: ee.Image, aoi: ee.Geometry, confidence: Optional[ee.Image] = None) -> Dict[str, Any]:
    """Land cover areas straight from a label image such as the Dynamic World composite."""
    scale = choose_scale(_aoi_area_ha(aoi))
    raw = ee.Dictionary(_area_report(label_image, aoi, scale, confidence)).getInfo()
    return _format_area_report(raw, scale)
