import io
import os
import logging
import datetime
from typing import List, Dict, Any, Optional
from xml.sax.saxutils import escape

try:
    from reportlab.lib.pagesizes import letter, A4
    from reportlab.lib import colors
    from reportlab.platypus import (
        SimpleDocTemplate, Paragraph, Spacer, Table, TableStyle, KeepTogether, HRFlowable, Image as RLImage
    )
    from reportlab.lib.styles import getSampleStyleSheet, ParagraphStyle
    from reportlab.graphics.shapes import Drawing, Rect, String, Group, Circle
    REPORTLAB_AVAILABLE = True
except ImportError:
    REPORTLAB_AVAILABLE = False

import ee
from gee_service import initialize_gee
from classifier import CLASS_NAME_TO_ID, LULC_CLASSES

logger = logging.getLogger(__name__)

# Standard Dynamic World & GeoClass color hexes
LULC_PALETTE = {
    "water": "#419BDF",
    "trees": "#397D49",
    "grass": "#88B053",
    "flooded_vegetation": "#7A87C6",
    "crops": "#E49635",
    "shrub_and_scrub": "#DFC35A",
    "built": "#C4281B",
    "bare": "#A59B8F",
    "snow_and_ice": "#B39FE1",
}

# In the order of the classifier's class ids
CLASS_KEYS = list(LULC_PALETTE)


def class_key(name: str) -> Optional[str]:
    """The palette key for a class, given the app's name for it ("Urban") or the key itself ("built")."""
    if name in LULC_PALETTE:
        return name
    class_id = CLASS_NAME_TO_ID.get(str(name).lower().strip())
    return CLASS_KEYS[class_id] if class_id is not None else None


def degrees(lat: float, lng: float) -> str:
    return f"{abs(lat):.4f}&deg; {'N' if lat >= 0 else 'S'}, {abs(lng):.4f}&deg; {'E' if lng >= 0 else 'W'}"


def compute_aoi_bounds(coords: List[List[float]]) -> Dict[str, float]:
    """
    Computes geographic bounding box and centroid from GeoJSON coordinates [[lng, lat], ...]
    """
    lngs = [pt[0] for pt in coords]
    lats = [pt[1] for pt in coords]
    min_lng, max_lng = min(lngs), max(lngs)
    min_lat, max_lat = min(lats), max(lats)
    centroid_lat = (min_lat + max_lat) / 2
    centroid_lng = (min_lng + max_lng) / 2
    return {
        "min_lng": min_lng,
        "max_lng": max_lng,
        "min_lat": min_lat,
        "max_lat": max_lat,
        "centroid_lat": centroid_lat,
        "centroid_lng": centroid_lng,
    }


def generate_insights(stats: Dict[str, Any]) -> List[Dict[str, str]]:
    """Plain statements the land cover shares support, with what to check next."""
    pct: Dict[str, float] = {}
    area: Dict[str, float] = {}
    for name, c in stats.items():
        key = class_key(name)
        if key:
            pct[key] = pct.get(key, 0.0) + c.get("percentage", 0.0)
            area[key] = area.get(key, 0.0) + c.get("area_ha", 0.0)
    built, trees, bare = (pct.get(k, 0.0) for k in ("built", "trees", "bare"))
    wet = pct.get("water", 0.0) + pct.get("flooded_vegetation", 0.0)
    vegetation = sum(pct.get(k, 0.0) for k in ("trees", "grass", "shrub_and_scrub", "flooded_vegetation"))
    farmed_or_built = built + pct.get("crops", 0.0)

    insights = []
    def add(category: str, color: str, text: str):
        insights.append({"category": category, "color": color, "text": text})

    if built >= 35.0:
        add("Mostly built-up", "#C0392B", f"Built-up land covers {built:.1f}% of the area. Hard surfaces shed rain quickly, so check drainage and flood risk.")
    elif built >= 15.0:
        add("Partly built-up", "#D35400", f"Built-up land covers {built:.1f}% of the area. Compare with an earlier date to see whether it is spreading.")
    else:
        add("Little built-up land", "#27AE60", f"Built-up land covers {built:.1f}% of the area.")
    if trees >= 40.0:
        add("Large tree cover", "#27AE60", f"Trees cover {trees:.1f}% of the area ({area.get('trees', 0.0):,.1f} ha).")
    if wet >= 10.0 or pct.get("flooded_vegetation", 0.0) >= 5.0:
        wet_ha = area.get("water", 0.0) + area.get("flooded_vegetation", 0.0)
        add("Water and wetland", "#2980B9", f"Water and wetland cover {wet:.1f}% of the area ({wet_ha:,.1f} ha). Their extent changes with the season.")
    if bare >= 20.0:
        add("Large bare areas", "#C0392B", f"Bare ground covers {bare:.1f}% of the area. Check exposed slopes for erosion.")
    add("Overall balance", "#34495E", f"Natural vegetation covers {vegetation:.1f}% of the area, and farmed or built-up land {farmed_or_built:.1f}%.")
    return insights


def generate_executive_pdf(
    coords: List[List[float]],
    statistics: Dict[str, Any],
    total_area_ha: float,
    start_date: str,
    end_date: str,
    cloud_cover: float = 20.0,
    model_type: str = "random_forest",
    cloud_mask_type: str = "both",
    seasonal_filter: str = "all",
    location_name: Optional[str] = None,
    sensor_label: Optional[str] = None,
    model_label: Optional[str] = None,
    scale_m: Optional[int] = None,
    confidence_mean: Optional[float] = None
) -> bytes:
    """
    Makes the PDF briefing: where the area is, how it was measured, its land cover and what
    to check next.
    """
    if not REPORTLAB_AVAILABLE:
        raise RuntimeError("ReportLab is not installed on this server. Please install reportlab to generate executive PDF briefings.")

    buffer = io.BytesIO()
    doc = SimpleDocTemplate(
        buffer,
        pagesize=letter,
        leftMargin=36,
        rightMargin=36,
        topMargin=36,
        bottomMargin=36
    )

    styles = getSampleStyleSheet()
    
    # Custom Brand Typography Styles
    title_style = ParagraphStyle(
        'DocTitle',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=20,
        leading=24,
        textColor=colors.HexColor('#1E3A24')
    )
    subtitle_style = ParagraphStyle(
        'DocSubtitle',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=10,
        leading=13,
        textColor=colors.HexColor('#5A6052')
    )
    h2_style = ParagraphStyle(
        'Heading2',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=12,
        leading=16,
        textColor=colors.HexColor('#1E3A24'),
        spaceBefore=8,
        spaceAfter=4
    )
    body_style = ParagraphStyle(
        'BodyText',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=8.5,
        leading=11.5,
        textColor=colors.HexColor('#2C3026')
    )
    meta_label = ParagraphStyle(
        'MetaLabel',
        parent=styles['Normal'],
        fontName='Helvetica-Bold',
        fontSize=8,
        leading=10,
        textColor=colors.HexColor('#5A6052')
    )
    meta_val = ParagraphStyle(
        'MetaVal',
        parent=styles['Normal'],
        fontName='Helvetica',
        fontSize=8.5,
        leading=11,
        textColor=colors.HexColor('#1A1C16')
    )

    number = ParagraphStyle('Number', parent=meta_val, alignment=2)
    number_label = ParagraphStyle('NumberLabel', parent=meta_label, alignment=2)

    story = []

    # 1. Header Banner & Executive Branding
    brand_table_data = [
        [
            Paragraph("<b>GeoClass</b>", subtitle_style),
            Paragraph(f"{datetime.datetime.now().strftime('%b %d, %Y')}", ParagraphStyle('RightMeta', parent=subtitle_style, alignment=2))
        ],
        [
            Paragraph("Land cover briefing", title_style),
            ''
        ]
    ]
    brand_table = Table(brand_table_data, colWidths=[380, 160])
    brand_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
    ]))
    story.append(brand_table)
    story.append(HRFlowable(width="100%", thickness=1.5, color=colors.HexColor('#7FA35C'), spaceAfter=8, spaceBefore=4))

    # 2. Geodetic Overview & Remote Sensing Stamp (Two-column layout)
    bounds = compute_aoi_bounds(coords)
    total_km2 = total_area_ha / 100.0

    masking_labels = {
        "both": "SCL and QA60",
        "scl": "Scene classification (SCL)",
        "qa60": "QA60",
        "none": "Off"
    }
    is_landsat = "landsat" in (sensor_label or "").lower()
    cloud_filter = "Landsat QA_PIXEL" if is_landsat else masking_labels.get(cloud_mask_type, cloud_mask_type)
    seasonal_labels = {
        "all": "All months",
        "dry": "Dry season",
        "wet": "Wet season"
    }

    geo_info = [
        [Paragraph("Centre", meta_label), Paragraph(degrees(bounds['centroid_lat'], bounds['centroid_lng']), meta_val)],
        [Paragraph("South-west", meta_label), Paragraph(degrees(bounds['min_lat'], bounds['min_lng']), meta_val)],
        [Paragraph("North-east", meta_label), Paragraph(degrees(bounds['max_lat'], bounds['max_lng']), meta_val)],
        [Paragraph("Area", meta_label), Paragraph(f"<b>{total_area_ha:,.1f} ha</b> ({total_km2:,.2f} km&sup2;)", meta_val)],
        [Paragraph("Coordinates", meta_label), Paragraph("WGS 84 (EPSG:4326)", meta_val)],
        [Paragraph("Place", meta_label), Paragraph(escape(location_name or "Drawn area"), meta_val)],
    ]
    geo_table = Table(geo_info, colWidths=[85, 175])
    geo_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
    ]))

    sensor_info = [
        [Paragraph("Imagery", meta_label), Paragraph(escape(sensor_label or "Sentinel-2"), meta_val)],
        [Paragraph("Measured at", meta_label), Paragraph(f"{scale_m} m per pixel" if scale_m else "Not recorded", meta_val)],
        [Paragraph("Period", meta_label), Paragraph(f"{escape(start_date)} to {escape(end_date)}", meta_val)],
        [Paragraph("Cloud removal", meta_label), Paragraph(f"{escape(cloud_filter)}, scenes up to {cloud_cover:.0f}% cloud", meta_val)],
        [Paragraph("Season", meta_label), Paragraph(escape(seasonal_labels.get(seasonal_filter, seasonal_filter)), meta_val)],
        [Paragraph("Method", meta_label), Paragraph(escape(model_label or model_type.replace("_", " ").capitalize()), meta_val)],
    ]
    sensor_table = Table(sensor_info, colWidths=[85, 175])
    sensor_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 2),
        ('TOPPADDING', (0, 0), (-1, -1), 2),
    ]))

    meta_grid = Table([
        [
            Paragraph("Where", h2_style),
            Paragraph("How it was measured", h2_style)
        ],
        [geo_table, sensor_table]
    ], colWidths=[265, 275])
    meta_grid.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BACKGROUND', (0, 1), (-1, 1), colors.HexColor('#F5F7F2')),
        ('BOX', (0, 1), (0, 1), 0.5, colors.HexColor('#D2D9C8')),
        ('BOX', (1, 1), (1, 1), 0.5, colors.HexColor('#D2D9C8')),
        ('PADDING', (0, 1), (-1, 1), 6),
    ]))
    story.append(meta_grid)
    story.append(Spacer(1, 10))

    # 3. Land Cover Distribution Breakdown & Vector Chart
    story.append(Paragraph("Land cover", h2_style))

    # Build Class Distribution Table Data
    table_headers = [
        Paragraph("Class", meta_label),
        Paragraph("Hectares", number_label),
        Paragraph("km&sup2;", number_label),
        Paragraph("Share", number_label),
        Paragraph("", meta_label)
    ]
    table_rows = [table_headers]

    # Sort classes by area descending
    sorted_classes = sorted(
        statistics.items(),
        key=lambda item: item[1].get("area_ha", 0),
        reverse=True
    )

    for raw_name, c_data in sorted_classes:
        key = class_key(raw_name)
        name = escape(LULC_CLASSES[CLASS_KEYS.index(key)] if key else str(raw_name))
        area_ha = c_data.get("area_ha", 0.0)
        pct = c_data.get("percentage", 0.0)
        area_km2 = area_ha / 100.0
        hex_color = LULC_PALETTE.get(key, "#7F8C8D")

        # Color dot + Class name
        class_cell = Paragraph(
            f'<font color="{hex_color}">&block;</font>&nbsp;<b>{name}</b>',
            body_style
        )
        ha_cell = Paragraph(f"{area_ha:,.1f}", number)
        km2_cell = Paragraph(f"{area_km2:,.2f}", number)
        pct_cell = Paragraph(f"<b>{pct:.1f}%</b>", number)

        # Vector distribution mini bar
        bar_d = Drawing(120, 8)
        bar_d.add(Rect(0, 1, 120, 6, fillColor=colors.HexColor('#E8ECE2'), strokeColor=None))
        bar_width = max(2, min(120, int((pct / 100.0) * 120)))
        bar_d.add(Rect(0, 1, bar_width, 6, fillColor=colors.HexColor(hex_color), strokeColor=None))

        table_rows.append([class_cell, ha_cell, km2_cell, pct_cell, bar_d])

    lulc_table = Table(table_rows, colWidths=[170, 75, 75, 75, 145])
    lulc_table.setStyle(TableStyle([
        ('BACKGROUND', (0, 0), (-1, 0), colors.HexColor('#E5EADF')),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('GRID', (0, 0), (-1, -1), 0.5, colors.HexColor('#D5DDD0')),
        ('ALIGN', (1, 0), (3, -1), 'RIGHT'),
        ('VALIGN', (0, 0), (-1, -1), 'MIDDLE'),
    ]))
    story.append(lulc_table)
    story.append(Spacer(1, 10))

    # 4. What stands out
    story.append(Paragraph("What stands out", h2_style))
    risk_insights = generate_insights(statistics)

    risk_table_rows = []
    for insight in risk_insights:
        badge = Paragraph(
            f'<b><font color="{insight["color"]}">{insight["category"]}</font></b>',
            meta_label
        )
        desc = Paragraph(insight["text"], body_style)
        risk_table_rows.append([badge, desc])

    risk_table = Table(risk_table_rows, colWidths=[180, 360])
    risk_table.setStyle(TableStyle([
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 3),
        ('TOPPADDING', (0, 0), (-1, -1), 3),
        ('LINEBELOW', (0, 0), (-1, -1), 0.5, colors.HexColor('#E8ECE2')),
    ]))
    story.append(risk_table)
    story.append(Spacer(1, 12))

    # 5. How far to trust it
    confidence = f"The classifier's average confidence here was {confidence_mean:.0f}%, which is not the same as accuracy. " if confidence_mean is not None else ""
    footer_text = (
        f"<b>These are estimates.</b> {confidence}Land cover was classified automatically from satellite images. "
        "Grass, shrub and wetland are often confused. Check important places against recent imagery or on the ground "
        "before relying on the figures. Made with GeoClass and Google Earth Engine."
    )
    story.append(HRFlowable(width="100%", thickness=0.75, color=colors.HexColor('#B8C2B0'), spaceAfter=4, spaceBefore=4))
    story.append(Paragraph(footer_text, ParagraphStyle('Footer', parent=body_style, fontSize=7, leading=9, textColor=colors.HexColor('#707567'))))

    # Build PDF
    doc.build(story)
    buffer.seek(0)
    return buffer.getvalue()
