# GeoClass Design System
> **Scientific Mapping Workstation Specification**  
> *Cartographic · Scientific · Editorial · Precise · Quiet · Professional*

---

## 00. Core Philosophy

GeoClass is designed as a **scientific mapping workstation**, not an AI dashboard or consumer SaaS tool. The visual language takes inspiration from geological surveys, cartographic publishing, field instrumentation, and remote sensing laboratories.

```
       ▲  Scientific, Cartographic, Editorial
      / \
     /   \  Precise & Quiet (No neon, No glassmorphism)
    /  ▲  \
   /  / \  \  Survey Green (#1E5A43) + White Paper (#FFFFFF)
  /__/___\__\
```

### The 5 Foundational Rules

1. **Map First**: The map is the primary workspace and dominates the viewport. All sidebars, toolbars, and inspection drawers exist solely to support spatial interaction.
2. **No AI Aesthetic**: Strictly avoid neon greens (`#00FF88`), glassmorphism, glossy rounded cards, bouncing animations, glowing borders, and AI buzzword chips (*"Powered by AI"*, *"Model Online"*).
3. **Scientific & Instrumental**: Visual references come from cartography, surveying, geology, and remote sensing. Controls resemble precision instruments.
4. **Information Density over Decoration**: Every icon, line, and readout communicates geospatial data. White space is calibrated for high information density without unnecessary padding.
5. **Colour belongs to the data**: the interface is white, ink and one deep green (`#1E5A43`, primary action and links). Class colours come from the legend. The study area outline is yellow (`#FFD400`) so it reads on any imagery.
6. **Say it plainly**: labels are words a first-time visitor knows. No uppercase tracking, badges, decorative icons or status dots.

---

## 01. Color System

The default interface is **white, with cool grey lines**, allowing satellite imagery, false-color composites, and raster overlays to provide visual richness.

### Primary Palette (Paper & Ink)

| Token | Hex | Role | Usage |
| :--- | :--- | :--- | :--- |
| `paper-50` | `#FFFFFF` | Main Surface | Workstation background, primary card surfaces |
| `paper-100` | `#F4F5F3` | Canvas & Backdrops | Secondary panel background, subtle hovers |
| `paper-200` | `#E9ECE8` | Elevated / Interactive | Active selections, input fills, dropdown hover |
| `line` | `#D9DDD8` | Structural Divider | 1px clean borders, panel dividers |
| `line-subtle` | `#E1E5E0` | Minor Gridline | Table row dividers, subtle separations |
| `line-strong` | `#B4BBB5` | Emphasized Border | Active input stroke, focus states |
| `ink-900` | `#16201B` | Primary Text | Headings, active values, high-contrast labels |
| `ink-700` | `#3D4741` | Secondary Text | Section headers, form labels |
| `ink-500` | `#5E6963` | Supporting Text | Body copy, secondary metadata, unit labels |
| `ink-400` | `#8A938D` | Subtle / Placeholder | Disabled states, empty placeholder text |

### Primary Brand & Functional Accents

| Token | Hex | Role | Usage |
| :--- | :--- | :--- | :--- |
| `survey-500` | `#1E5A43` | Primary Brand | Primary action buttons, active tab underline, AOI vector border |
| `survey-600` | `#174A37` | Hover Accent | Primary button hover, pressed states |
| `survey-100` | `#E3EEE8` | Accent Wash | Active selection background, highlighted tag fill |
| `topo-500` | `#33606E` | Secondary Accent | Secondary metrics, analytical charts, elevation tools |
| `topo-600` | `#355A61` | Secondary Hover | Hover state on secondary interactive tools |
| `vegetation-500` | `#4C6B59` | Environmental Data | NDVI values, forest/canopy data, ecological readouts |
| `vegetation-100` | `#E6EFE9` | Vegetation Wash | Background badge for environmental metrics |
| `warning-500` | `#8F6A1C` | Warning / Advisory | High cloud cover warnings, incomplete data bounds |
| `danger-500` | `#A84E42` | Error / Alert | Boundary invalidity, acquisition failure |

### Colour roles

* **Survey green (`#1E5A43`)**: primary button, links, focus, selected items.
* **Yellow (`#FFD400`)**: the study area outline, nothing else.
* **Class colours**: map, legend, tables and charts share one set.

---

## 02. Dark Mode (Secondary Workspace)

Dark mode is a secondary, low-glare option for long nighttime analysis sessions—never the primary brand identity.

| Token | Hex | Usage |
| :--- | :--- | :--- |
| `dark-bg` | `#171A17` | Canvas and background |
| `dark-surface` | `#20241F` | Panels and sidebars |
| `dark-surface-2` | `#292D28` | Cards and inputs |
| `dark-line` | `#3A3E38` | Structural 1px borders |
| `dark-text` | `#F1EFE7` | Primary text |
| `dark-muted` | `#A4AAA2` | Muted labels and coordinates |
| `dark-accent` | `#D47747` | Active indicator / survey accent |

*Prohibited in dark mode*: Electric green (`#00FF88`), neon cyan, glowing borders.

---

## 03. Typography

The typography reinforces precision and scientific publishing.

### Typefaces

* **Primary UI (`IBM Plex Sans`)**: Used for all standard interface text, buttons, labels, and headers.
* **Monospace (`IBM Plex Mono`)**: Used in code samples and on the methods page. The workspace uses the interface face with tabular figures.

### Type Scale

| Level | Size / Line Height | Weight | Font | Usage |
| :--- | :--- | :--- | :--- | :--- |
| **Display** | `32px / 38px` | `600` (SemiBold) | IBM Plex Sans | Project titles, prominent analysis metrics |
| **Page Heading** | `24px / 30px` | `600` (SemiBold) | IBM Plex Sans | Main modal titles, dashboard headings |
| **Section Heading** | `15px / 20px` | `600` (SemiBold) | IBM Plex Sans | Sidebar section titles (`Area of Interest`, `Layers`) |
| **Body** | `14px / 21px` | `400` (Regular) | IBM Plex Sans | Descriptive copy, parameter explanations |
| **Small UI** | `12px / 17px` | `500` (Medium) | IBM Plex Sans | Layer titles, dropdown items, tooltips |
| **Technical Metadata** | `11px / 16px` | `400` / `500` | IBM Plex Mono | Lat/Long, date ranges, sensor bands, EPSG:4326 |

### Casing Convention

* **Sentence case by default**: Use `Satellite imagery`, `True color composite`, `Area of interest`.
* **Uppercase reserved for technical abbreviations**: `SENSOR`, `RESOLUTION`, `CLOUD COVER`, `COORDINATES`, `EPSG:4326`, `NDVI`, `SAR`.

---

## 04. Spacing & Geometry

GeoClass adheres to a strict **4px base grid** with compact, information-dense spacing.

### Spacing Scale

* `4px`: Micro gap (badge padding, icon-to-label spacing)
* `8px`: Compact control padding, item row gaps
* `12px`: Field spacing, group margins
* `16px`: Standard panel padding, card content padding
* `20px`: Topbar horizontal padding
* `24px`: Major section separation
* `32px`: Workspace gutter

### Corner Radii

Restrained and architectural. Avoid pill shapes.

| Component | Radius |
| :--- | :--- |
| Inputs & Selects | `4px` |
| Buttons | `4px` |
| Cards & Popovers | `6px` |
| Panels & Drawers | `0px` (flush with screen borders) |
| Map Viewport | `0px` (seamless edge-to-edge) |
| Floating Map Toolbars | `4px` |
| Badges & Status Tags | `3px` |

### Borders vs Shadows

* **Primary separation**: `1px solid #D9DDD8` (`var(--gc-line)`).
* **Shadows**: Minimal.
  * Default: `none`
  * Floating map controls: `0 2px 8px rgba(32, 37, 34, 0.12)`
  * Dropdowns & Modals: `0 4px 16px rgba(32, 37, 34, 0.14)`

---

## 05. Component Specifications

### Buttons

* **Primary Button**:
  * Background: `#1E5A43` (`var(--gc-survey-500)`)
  * Text: `#FFFFFF`, weight 500, size 13px
  * Height: `36px`, padding `0 14px`
  * Radius: `4px`
  * Hover: `#174A37`
* **Secondary / Outline Button**:
  * Background: Transparent
  * Border: `1px solid #D9DDD8`
  * Text: `#16201B`, size 13px
  * Hover: Background `#F4F5F3`
* **Ghost Action**:
  * Background: Transparent
  * Text: `#3D4741`
  * Hover: Background `#E9ECE8`, radius 4px

### Inputs & Form Controls

* Background: `#FFFFFF` (`paper-50`)
* Border: `1px solid #D9DDD8`
* Radius: `4px`
* Height: `34px`
* Text: `#16201B`, placeholder `#8A938D`
* Focus: Border `#1E5A43`, ring `0 0 0 1px #1E5A43`

### Map Toolbars & Instrument Controls

Floating map instruments must feel like optical surveying gear:
* Background: `#FFFFFF`
* Border: `1px solid #D9DDD8`
* Radius: `4px`
* Item size: `32px x 32px`
* Active item: Background `#E3EEE8`, icon `#1E5A43`

---

## 06. Application Layout

Three columns: settings, map, results. There is no status row or bottom drawer.

* **Header** (`52px`): brand, quick search (⌘K), Saved, Watch, Save, Share.
* **Set up** (`292px`, folds): area, period, imagery, method, and one primary button at the foot.
* **Map**: everything left over. Fixed lanes keep items apart: tools top left, view controls right, messages top centre under the tools, legend bottom left, scale bottom right. New overlays go in one of these lanes.
* **Results / Layers** (`372px`, folds): progress while an analysis runs, then the result. Longer reading opens in the Full report dialog.
* Below `1360px` only one side panel is open at a time. Below `1024px` they become drawers with a text-only bottom bar.
* The map frames the study area with equal margins whenever the area or the map size changes, until the user moves it. **Centre** brings it back.

---

## 07. Cartographic Iconography

Icons support technical precision rather than decorative flourish:
* 16px standard size, 1.5px stroke weight.
* Clean geometrical contours (polygon boundaries, contour lines, radar wave pulses, leaf chloroplasts).
* No rounded multi-colored background circles.

---

## 08. CSS Variables & Tailwind Configuration

```css
:root {
  --gc-paper-50: #FFFFFF;
  --gc-paper-100: #F4F5F3;
  --gc-paper-200: #E9ECE8;

  --gc-line: #D9DDD8;
  --gc-line-subtle: #E1E5E0;
  --gc-line-strong: #B4BBB5;

  --gc-ink-900: #16201B;
  --gc-ink-700: #3D4741;
  --gc-ink-500: #5E6963;
  --gc-ink-400: #8A938D;

  --gc-survey-500: #1E5A43;
  --gc-survey-600: #174A37;
  --gc-survey-100: #E3EEE8;

  --gc-topo-500: #33606E;
  --gc-topo-600: #355A61;

  --gc-vegetation-500: #4C6B59;
  --gc-vegetation-100: #E6EFE9;

  --gc-warning-500: #8F6A1C;
  --gc-danger-500: #A84E42;

  --gc-radius-sm: 2px;
  --gc-radius-md: 4px;
  --gc-radius-lg: 6px;
}
```
