import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	controlUiRenderedExampleInitialState,
	controlUiRenderedExampleStateForMessage,
} from "../../docs/src/components/control-ui-rendered-example-data";
import {
	type CircuitDocument,
	type Component,
	LED_INDICATOR_COLOURS,
	POTENTIOMETER_TAPERS,
	WINDING_ROLES,
	collectPolarityIssues,
	collectTaperIssues,
	componentDevices,
	convertCircuitDocumentFile,
	convertCircuitDocumentFileWithReport,
	extractDeviceInterface,
	extractPanel,
	invalidTaperTableReason,
	parseCircuitDocumentFile,
	serializeCircuitDocumentFile,
	serializeCircuitJsonDocument,
	serializeVdspCircuitDocument,
	validateComponentDevices,
	validateComponentWindings,
	validateDocument,
} from "../../packages/core/src/index";

const ROOT_DIR = join(import.meta.dir, "..", "..");

// The components half of a complete .vdsp. The interface page's example shows
// only the interface blocks, so this tail makes it a document core can parse.
const INTERFACE_EXAMPLE_TAIL = `source:
  format: interchange
  filename: interface-demo.vdsp
components:
  - id: IN
    kind: jack
    name: IN
    origin:
      x: 0
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 1
        position:
          x: 0
          y: 0
      - name: b
        node: 0
        position:
          x: 0
          y: 20
    properties:
      Role: input
  - id: DRIVE
    kind: potentiometer
    name: DRIVE
    origin:
      x: 40
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 1
        position:
          x: 40
          y: 0
      - name: b
        node: 2
        position:
          x: 40
          y: 20
      - name: wiper
        node: 3
        position:
          x: 60
          y: 10
    properties:
      Resistance:
        raw: "100k"
        value: 100000
        unit: ""
      Wipe: "0.5"
      Sweep: Logarithmic
  - id: OUT
    kind: jack
    name: OUT
    origin:
      x: 80
      y: 0
    rotation: 0
    flipped: false
    terminals:
      - name: a
        node: 3
        position:
          x: 60
          y: 10
      - name: b
        node: 0
        position:
          x: 80
          y: 20
    properties:
      Role: output
  - id: GND1
    kind: ground
    name: GND1
    origin:
      x: 0
      y: 20
    rotation: 0
    flipped: false
    terminals:
      - name: t
        node: 0
        position:
          x: 0
          y: 20
    properties: {}
wires: []
directives: []
diagnostics: []
rawAttributes: {}
`;

function readRepoFile(path: string): string {
	return readFileSync(join(ROOT_DIR, path), "utf8");
}

function readRepoBytes(path: string): Buffer {
	return readFileSync(join(ROOT_DIR, path));
}

function readRepoJson<T>(path: string): T {
	return JSON.parse(readRepoFile(path)) as T;
}

describe("GitHub Pages documentation site", () => {
	test("builds Pages with Astro Starlight and generated API reference docs", () => {
		const packageJson = JSON.parse(readRepoFile("package.json")) as {
			scripts: Record<string, string>;
			devDependencies: Record<string, string>;
		};

		expect(packageJson.scripts["build:pages"]).toBe("astro build");
		expect(packageJson.scripts["docs:dev"]).toBe("astro dev");
		expect(packageJson.scripts["docs:preview"]).toBe("astro preview");
		expect(packageJson.devDependencies).toHaveProperty("@astrojs/starlight");
		expect(packageJson.devDependencies).toHaveProperty("astro");
		expect(packageJson.devDependencies).toHaveProperty("starlight-typedoc");
		expect(packageJson.devDependencies).toHaveProperty("typedoc");
		expect(packageJson.devDependencies).toHaveProperty(
			"typedoc-plugin-markdown",
		);
		expect(packageJson.devDependencies).toHaveProperty("three");

		expect(existsSync(join(ROOT_DIR, "scripts/build-pages.ts"))).toBe(false);
		expect(existsSync(join(ROOT_DIR, "docs", "public", ".nojekyll"))).toBe(
			true,
		);

		const astroConfig = readRepoFile("astro.config.mjs");
		expect(astroConfig).toContain("starlight");
		expect(astroConfig).toContain("starlightTypeDoc");
		expect(astroConfig).toContain("typeDocSidebarGroup");
		expect(astroConfig).toContain('site: "https://vessel-dsp.github.io/core/"');
		expect(astroConfig).toContain('base: "/core"');
		expect(astroConfig).toContain('srcDir: "./docs/src"');
		expect(astroConfig).toContain('publicDir: "./docs/public"');
		expect(astroConfig).toContain('outDir: "./gh-pages"');
		expect(astroConfig).toContain(
			'baseUrl: "https://github.com/vessel-dsp/core/edit/main/"',
		);
		expect(astroConfig).toContain('label: "Examples"');
		expect(astroConfig).toContain('link: "/examples/pro-co-rat/"');
		expect(astroConfig).toContain('"packages/core/src/index.ts"');
		expect(astroConfig).toContain('"packages/stompbox/src/index.ts"');
		expect(astroConfig).toContain('"packages/control-ui/src/index.ts"');
		expect(astroConfig).toContain('"packages/visual-effects/src/index.ts"');
		expect(astroConfig).toContain('"packages/amp/src/index.ts"');
		expect(astroConfig).toContain('"packages/cabinet/src/index.ts"');
		expect(astroConfig).toContain('"packages/chain/src/index.ts"');
		expect(astroConfig).toContain('tsconfig: "tsconfig.docs.json"');
		expect(astroConfig).toContain('label: "Controls"');
		expect(astroConfig).toContain('link: "/guides/controls/"');
		expect(astroConfig).toContain('label: "Control UI"');
		expect(astroConfig).toContain('link: "/guides/control-ui/"');
		expect(astroConfig).toContain('label: "Signal Chain"');
		expect(astroConfig).toContain('link: "/guides/signal-chain/"');
		expect(astroConfig).toContain('label: "Programs and Firmware"');
		expect(astroConfig).toContain('link: "/formats/programs-and-firmware/"');

		const stompboxPackage = JSON.parse(
			readRepoFile("packages/stompbox/package.json"),
		) as {
			dependencies?: Record<string, string>;
			devDependencies?: Record<string, string>;
		};
		expect(stompboxPackage.dependencies ?? {}).not.toHaveProperty("three");
		expect(stompboxPackage.devDependencies ?? {}).not.toHaveProperty("three");
	});

	test("documents the core, format, and stompbox workflows", () => {
		const contentConfig = readRepoFile("docs/src/content.config.ts");
		expect(contentConfig).toContain("docsLoader");
		expect(contentConfig).toContain("docsSchema");

		const landingPage = readRepoFile("docs/src/content/docs/index.mdx");
		expect(landingPage).toContain("title: VesselDSP Docs");
		expect(landingPage).toContain("@vessel-dsp/core");
		expect(landingPage).toContain("@vessel-dsp/stompbox");
		expect(landingPage).toContain("@vessel-dsp/control-ui");
		expect(landingPage).toContain("@vessel-dsp/visual-effects");
		expect(landingPage).toContain("@vessel-dsp/amp");
		expect(landingPage).toContain("@vessel-dsp/cabinet");
		expect(landingPage).toContain("@vessel-dsp/compiler");
		expect(landingPage).toContain("@vessel-dsp/runtime");
		expect(landingPage).toContain("@vessel-dsp/chain");
		expect(landingPage).toContain("@vessel-dsp/player");
		expect(landingPage).toContain("The published packages are");
		expect(landingPage).not.toContain("not yet published to npm");
		expect(landingPage).toContain("/core/guides/signal-chain/");
		expect(landingPage).toContain("CircuitDocument");
		expect(landingPage).toContain("class hooks");
		expect(landingPage).toContain("theme provider");
		expect(landingPage).not.toContain("generated-3d-previews");
		expect(landingPage).toContain("/core/guides/controls/");
		expect(landingPage).toContain("/core/reference/api/readme/");
		expect(landingPage).not.toMatch(/playground|workbench|custom editor/i);

		const gettingStarted = readRepoFile(
			"docs/src/content/docs/guides/getting-started.mdx",
		);
		expect(gettingStarted).toContain("npm install @vessel-dsp/core");
		expect(gettingStarted).toContain("parseCircuitDocumentFile");
		expect(gettingStarted).toContain("serializeCircuitJsonDocument");

		const formatsPage = readRepoFile("docs/src/content/docs/formats/index.mdx");
		expect(formatsPage).toContain(".vdsp");
		expect(formatsPage).toContain(".asc");
		expect(formatsPage).toContain(".schx");
		expect(formatsPage).toContain(".circuit.json");
		expect(formatsPage).toContain("drop-with-diagnostics");
		expect(formatsPage).toContain("CONTROL_ROLE_VALUES");
		expect(formatsPage).toContain("playbackClaim: true");
		expect(formatsPage).toContain("invalid-control-role");
		expect(formatsPage).toContain("circuit-interchange/v4");
		expect(formatsPage).toContain("interchangeSchema");
		expect(formatsPage).toContain("/core/formats/programs-and-firmware/");
		expect(formatsPage).toContain("deviceInterface.controls[].role");

		const stompboxPage = readRepoFile(
			"docs/src/content/docs/guides/stompbox.mdx",
		);
		expect(stompboxPage).toContain("vdsp-declared");
		expect(stompboxPage).toContain("auto-generated");
		expect(stompboxPage).toContain("includePowerJack: false");
		expect(stompboxPage).toContain("hardwareProfile");
		expect(stompboxPage).toContain("stompbox-demo-profiles.json");
		expect(stompboxPage).not.toContain("DEMO_STOMPBOX_HARDWARE_PROFILE");
		expect(stompboxPage).toContain("minPartClearanceMm");
		expect(stompboxPage).toContain("placement-clearance");
		expect(stompboxPage).toContain("createStompboxPreviewGlb");
		expect(stompboxPage).toContain("createStompboxAppearancePatch");
		expect(stompboxPage).toContain("resolveStompboxAppearance");
		expect(stompboxPage).toContain("createStompboxDrillTemplateSvgFromVdsp");
		expect(stompboxPage).toContain(
			"Optional text, SVG, or image decal metadata",
		);
		expect(stompboxPage).toContain("Stickers and decals");
		expect(stompboxPage).toContain('placement: { kind: "grid"');
		expect(stompboxPage).toContain('kind: "image"');
		expect(stompboxPage).toContain('face: "back"');
		expect(stompboxPage).toContain("at least 12 mm");
		expect(stompboxPage).toContain("40 mm wide face can address");
		expect(stompboxPage).toContain("fontFamily: '\"Roboto\", sans-serif'");
		expect(stompboxPage).toContain("Google Font");
		expect(stompboxPage).toContain("Knob bodies keep the");
		expect(stompboxPage).toContain(
			"material colors from their imported CAD/GLB assets",
		);
		expect(stompboxPage).not.toContain("knob: { color:");
		expect(stompboxPage).toContain(
			"/core/examples/stompbox-mxr-style-preview.glb",
		);
		expect(stompboxPage).toContain(
			"/core/examples/stompbox-mxr-style-drill-template-preview.svg",
		);
		expect(stompboxPage).toContain(
			"/core/examples/stompbox-mxr-style-drill-layout.json",
		);
		expect(stompboxPage).toContain(
			'import StompboxGlbViewer from "../../../components/StompboxGlbViewer.astro";',
		);
		expect(stompboxPage).toContain(
			'import StompboxPreviewPresetGroup from "../../../components/StompboxPreviewPresetGroup.astro";',
		);
		expect(stompboxPage).toContain("<StompboxPreviewPresetGroup");
		expect(stompboxPage).toContain(
			'<StompboxGlbViewer src="/core/examples/stompbox-mxr-style-preview.glb" view="top"',
		);
		expect(stompboxPage).toContain(
			'<StompboxGlbViewer src="/core/examples/stompbox-mxr-style-preview.glb"',
		);
		expect(stompboxPage).toContain("data-stompbox-drill-template-preview");
		expect(stompboxPage).toContain("data-stompbox-drill-layout-download");
		expect(stompboxPage).toContain("presets={demoProfiles.previewPresets}");
		expect(stompboxPage).toContain("linework={true}");
		expect(stompboxPage).toContain('lineworkColor="#eb7223"');
		expect(stompboxPage).toContain("orthographic top camera");
		expect(stompboxPage).toContain("CAD-style linework");
		expect(stompboxPage).toContain("EdgesGeometry");
		expect(stompboxPage).toContain("backgroundColor");
		expect(stompboxPage).toContain("gridColor");
		expect(stompboxPage).toContain("gridOpacity");
		expect(stompboxPage).toContain("toon edge pass and thicker outline");
		expect(stompboxPage).toContain("grain={true}");
		expect(stompboxPage).toContain("screen-space grain");
		expect(stompboxPage).toContain("@vessel-dsp/control-ui");
		expect(stompboxPage).toContain("PanelMessage");

		expect(
			existsSync(
				join(ROOT_DIR, "docs/public/vendor/vessel-dsp/visual-effects/index.js"),
			),
		).toBe(true);
		expect(readRepoFile("astro.config.mjs")).not.toContain(
			"generated-3d-previews",
		);
		expect(
			existsSync(
				join(
					ROOT_DIR,
					"docs/src/content/docs/guides/generated-3d-previews.mdx",
				),
			),
		).toBe(false);

		const controlsPage = readRepoFile(
			"docs/src/content/docs/guides/controls.mdx",
		);
		expect(controlsPage).toContain("title: Controls");
		expect(controlsPage).toContain("extractPanel(document)");
		expect(controlsPage).toContain("parseCircuitDocumentFile");
		expect(controlsPage).toContain("CircuitDocument");
		expect(controlsPage).toContain("PanelPlacementMetadata");
		expect(controlsPage).toContain('kind: "potentiometer"');
		expect(controlsPage).toContain('RuntimeDescriptor: "true"');
		expect(controlsPage).toContain("Legacy runtime descriptors");
		expect(controlsPage).toContain("validateVdspCircuitDocumentSchema(source)");
		expect(controlsPage).toContain("validateSourceRuntimeBoundary(document)");
		expect(controlsPage).toContain("Wipe");
		expect(controlsPage).toContain("StepLabels");
		expect(controlsPage).toContain("ControlStyle");
		expect(controlsPage).toContain("Role");
		expect(controlsPage).toContain("ControlRole");
		expect(controlsPage).toContain("CONTROL_ROLE_VALUES");
		expect(controlsPage).toContain("validateDocument(document, { rules:");
		expect(controlsPage).toContain("harmony-voice-a");
		expect(controlsPage).toContain("panel.faces[]");
		expect(controlsPage).toContain("extractDeviceInterface");
		expect(controlsPage).toContain("PanelMessage");
		expect(controlsPage).toContain("defaultControlState");
		expect(controlsPage).toContain("@vessel-dsp/control-ui");
		expect(controlsPage).toContain("@vessel-dsp/stompbox");
		expect(controlsPage).toContain("displays?: readonly DisplayIndicator[]");
		expect(controlsPage).toContain("Display indicators");
		expect(controlsPage).toContain("DisplayKind");
		expect(controlsPage).not.toMatch(/playground|workbench|custom editor/i);

		const controlUiPage = readRepoFile(
			"docs/src/content/docs/guides/control-ui.mdx",
		);
		expect(controlUiPage).toContain("title: Control UI");
		expect(controlUiPage).toContain(
			'import ControlUiRenderedExample from "../../../components/ControlUiRenderedExample.astro";',
		);
		expect(controlUiPage).toContain("<ControlUiRenderedExample />");
		expect(controlUiPage).toContain("## Rendered UI");
		expect(controlUiPage).toContain(
			"npm install @vessel-dsp/core @vessel-dsp/control-ui react react-dom",
		);
		expect(controlUiPage).toContain("@vessel-dsp/control-ui/styles.css");
		expect(controlUiPage).toContain("ControlSurface");
		expect(controlUiPage).toContain("ControlUiThemeProvider");
		expect(controlUiPage).toContain("createControlUiState");
		expect(controlUiPage).toContain("PedalControlExample");
		expect(controlUiPage).toContain("useControlState");
		expect(controlUiPage).toContain("onPanelMessage");
		expect(controlUiPage).toContain('bypass: "footswitch"');
		expect(controlUiPage).toContain('mode: "detented-rotary-select"');
		expect(controlUiPage).toContain("onMessage={controls.dispatchMessage}");
		expect(controlUiPage).toContain("className");
		expect(controlUiPage).toContain("classNames");
		expect(controlUiPage).toContain("Tailwind");
		expect(controlUiPage).toContain("theme");
		expect(controlUiPage).toContain("PanelMessage");
		expect(controlUiPage).not.toMatch(/playground|workbench/i);

		const signalChainPage = readRepoFile(
			"docs/src/content/docs/guides/signal-chain.mdx",
		);
		expect(signalChainPage).toContain("title: Signal Chain");
		expect(signalChainPage).toContain("@vessel-dsp/chain");
		expect(signalChainPage).toContain(
			"input-profile -> [user nodes] -> master",
		);
		expect(signalChainPage).toContain("SignalChain");
		expect(signalChainPage).toContain("InputProfileNode");
		expect(signalChainPage).toContain("guitarCableLengthMeters");
		expect(signalChainPage).toContain("CabinetIrNode");
		expect(signalChainPage).toContain("instantiateNamEngine");
		expect(signalChainPage).toContain("nam-engine.wasm");
		expect(signalChainPage).toContain("is on npm");
		expect(signalChainPage).not.toContain("not yet on npm");
		expect(signalChainPage).toContain("ConvNet");
		expect(signalChainPage).toContain("## Power supply");
		expect(signalChainPage).toContain("SUPPLY_PROFILES");
		expect(signalChainPage).toContain("profileFromMeasurement");
		expect(signalChainPage).toContain("alkaline-depleted-specimen");
		expect(signalChainPage).toContain("ideal rms: 0.20087");
		expect(signalChainPage).toContain("Mains-fed amps are refused by design");
		expect(signalChainPage).not.toContain(
			"Power-supply rail sag is not implemented",
		);
		expect(signalChainPage).not.toMatch(/playground|workbench|custom editor/i);

		const controlUiExample = readRepoFile(
			"docs/src/components/ControlUiRenderedExample.astro",
		);
		expect(controlUiExample).toContain("renderToStaticMarkup");
		expect(controlUiExample).toContain("createRoot");
		expect(controlUiExample).toContain("ControlUiRenderedExampleClient");
		expect(controlUiExample).toContain("data-control-ui-rendered-example");
		expect(controlUiExample).toContain("ControlSurface");
		expect(controlUiExample).toContain("ControlUiThemeProvider");
		expect(controlUiExample).toContain(
			"../../../packages/control-ui/src/styles.css",
		);
		expect(controlUiExample).toContain("control-ui-rendered-example__panel");

		const controlUiExampleClient = readRepoFile(
			"docs/src/components/ControlUiRenderedExampleClient.tsx",
		);
		expect(controlUiExampleClient).toContain('import React from "react";');
		expect(controlUiExampleClient).toContain("useControlState");
		expect(controlUiExampleClient).toContain("controls.dispatchMessage");
		expect(controlUiExampleClient).not.toContain("console.log");
		expect(controlUiExampleClient).not.toContain(
			"[vessel-dsp/control-ui] PanelMessage emitted",
		);

		const controlUiExampleData = readRepoFile(
			"docs/src/components/control-ui-rendered-example-data.ts",
		);
		expect(controlUiExampleData).toContain("createControlUiState");
		expect(controlUiExampleData).toContain('bypass: "footswitch"');
		expect(controlUiExampleData).toContain('mode: "detented-rotary-select"');

		const demoProfiles = readRepoJson<{
			defaultStyleProfileId?: string;
			artifactCadPartsRoot?: string;
			partProfiles?: Record<
				string,
				{
					label?: string;
					geometry?: {
						kind?: string;
						diameterMm?: number;
						outerDiameterMm?: number;
					};
					assets?: { glbRelativePath?: string; stepRelativePath?: string };
				}
			>;
			enclosureProfiles?: Record<
				string,
				{
					topFace?: {
						usableRectMm?: {
							x?: number;
							y?: number;
							width?: number;
							height?: number;
						};
					};
				}
			>;
			styleProfiles?: readonly {
				id?: string;
				defaultPartIds?: {
					largeKnob?: string;
					knob?: string;
					smallKnob?: string;
				};
				layout?: { knobGrid?: string; sideHardware?: string };
			}[];
			previewPresets?: readonly {
				id?: string;
				label?: string;
				src?: string;
				drillTemplateSrc?: string;
				drillLayoutSrc?: string;
				backgroundColor?: string;
				gridColor?: string;
				gridOpacity?: number;
				toon?: boolean;
				toonEdgeColor?: string;
				grain?: boolean;
				grainScale?: number;
				grainIntensity?: number;
				linework?: boolean;
				lineworkColor?: string;
				crt?: boolean;
				glitch?: boolean;
			}[];
		}>("docs/src/data/stompbox-demo-profiles.json");
		expect(demoProfiles.defaultStyleProfileId).toBe("mxr-style");
		expect(demoProfiles.artifactCadPartsRoot).toBe(
			"packages/stompbox/assets/cad/parts",
		);
		expect(
			demoProfiles.enclosureProfiles?.["box-1590b"]?.topFace?.usableRectMm,
		).toEqual({
			x: -29.25,
			y: -54.75,
			width: 58.5,
			height: 109.5,
		});
		expect(
			demoProfiles.enclosureProfiles?.["box-1590a"]?.topFace?.usableRectMm,
		).toEqual({
			x: -18.5,
			y: -45.25,
			width: 37,
			height: 90.5,
		});
		expect(demoProfiles.styleProfiles?.map((profile) => profile.id)).toEqual([
			"mxr-style",
			"boss-style",
		]);
		expect(
			demoProfiles.styleProfiles?.find((profile) => profile.id === "boss-style")
				?.defaultPartIds,
		).toEqual({
			largeKnob: "knob-davies-1105",
			knob: "knob-davies-1100",
			smallKnob: "knob-davies-1900h",
		});
		expect(
			demoProfiles.styleProfiles?.find((profile) => profile.id === "mxr-style")
				?.defaultPartIds,
		).toEqual({
			largeKnob: "knob-mxr-style-fluted-large",
			knob: "knob-mxr-style-fluted-medium",
			smallKnob: "knob-mxr-style-fluted-small",
		});
		expect(
			demoProfiles.partProfiles?.["knob-davies-1100"]?.geometry?.diameterMm,
		).toBeCloseTo(19.81, 2);
		expect(
			demoProfiles.partProfiles?.["knob-davies-1105"]?.geometry?.diameterMm,
		).toBeCloseTo(26.92, 2);
		expect(
			demoProfiles.partProfiles?.["knob-davies-1900h"]?.geometry?.diameterMm,
		).toBeCloseTo(12.8, 2);
		expect(
			demoProfiles.partProfiles?.["knob-mxr-style-fluted-small"]?.geometry
				?.diameterMm,
		).toBeCloseTo(20.2, 2);
		expect(
			demoProfiles.partProfiles?.["knob-mxr-style-fluted-medium"]?.geometry
				?.diameterMm,
		).toBeCloseTo(24.4, 2);
		expect(
			demoProfiles.partProfiles?.["knob-mxr-style-fluted-large"]?.geometry
				?.diameterMm,
		).toBeCloseTo(29.9, 2);
		expect(
			demoProfiles.partProfiles?.["led-bezel-lh5"]?.assets?.glbRelativePath,
		).toBe("led-bezel-lh5/.pedal-parts-and-kits-bzl-5mm-p.step.glb");
		expect(demoProfiles.previewPresets?.map((preset) => preset.id)).toEqual([
			"mxr-style",
			"boss-style",
		]);
		expect(demoProfiles.previewPresets?.map((preset) => preset.src)).toEqual([
			"/core/examples/stompbox-mxr-style-preview.glb",
			"/core/examples/stompbox-boss-style-preview.glb",
		]);
		expect(
			demoProfiles.previewPresets?.map((preset) => preset.drillTemplateSrc),
		).toEqual([
			"/core/examples/stompbox-mxr-style-drill-template-preview.svg",
			"/core/examples/stompbox-boss-style-drill-template-preview.svg",
		]);
		expect(
			demoProfiles.previewPresets?.map((preset) => preset.drillLayoutSrc),
		).toEqual([
			"/core/examples/stompbox-mxr-style-drill-layout.json",
			"/core/examples/stompbox-boss-style-drill-layout.json",
		]);
		expect(demoProfiles.previewPresets?.map((preset) => preset.label)).toEqual([
			"MXR style, two knobs",
			"Boss style, three knobs",
		]);
		expect(demoProfiles.previewPresets?.map((preset) => preset.toon)).toEqual([
			true,
			true,
		]);
		expect(demoProfiles.previewPresets?.map((preset) => preset.grain)).toEqual([
			true,
			true,
		]);
		expect(demoProfiles.previewPresets?.map((preset) => preset.crt)).toEqual([
			true,
			true,
		]);
		expect(demoProfiles.previewPresets?.map((preset) => preset.glitch)).toEqual(
			[true, true],
		);
		expect(
			demoProfiles.previewPresets?.map((preset) => preset.linework),
		).toEqual([true, true]);

		const viewer = readRepoFile("docs/src/components/StompboxGlbViewer.astro");
		expect(viewer).toContain("data-stompbox-glb-viewer");
		expect(viewer).not.toContain("data-stompbox-preset-select");
		expect(viewer).not.toContain("stompbox-glb-viewer__toolbar");
		expect(viewer).not.toContain("data-stompbox-live-state-controls");
		expect(viewer).not.toContain("stompbox-glb-viewer__live-state");
		expect(viewer).toContain("data-view-mode");
		expect(viewer).toContain("data-interactive");
		expect(viewer).toContain("linework?: boolean;");
		expect(viewer).toContain("lineworkColor?: string;");
		expect(viewer).toContain("backgroundColor?: string;");
		expect(viewer).toContain("gridColor?: string;");
		expect(viewer).toContain("gridOpacity?: number;");
		expect(viewer).toContain("toon?: boolean;");
		expect(viewer).toContain("toonEdgeColor?: string;");
		expect(viewer).toContain("grain?: boolean;");
		expect(viewer).toContain("grainScale?: number;");
		expect(viewer).toContain("grainIntensity?: number;");
		expect(viewer).toContain("props.grainIntensity ?? 0.05");
		expect(viewer).toContain("crtBrightness?: number;");
		expect(viewer).toContain("crtContrast?: number;");
		expect(viewer).toContain("crtSaturation?: number;");
		expect(viewer).toContain("props.crtVignette ?? 0.75");
		expect(viewer).toContain("props.crtContrast ?? 0.95");
		expect(viewer).toContain("props.crtBloomIntensity ?? 0.5");
		expect(viewer).toContain("props.crtBloomThreshold ?? 0.75");
		expect(viewer).toContain("data-linework");
		expect(viewer).toContain("data-linework-color");
		expect(viewer).toContain("data-background-color");
		expect(viewer).toContain("data-grid-color");
		expect(viewer).toContain("data-grid-opacity");
		expect(viewer).toContain("data-toon");
		expect(viewer).toContain("data-toon-edge-color");
		expect(viewer).toContain("data-grain");
		expect(viewer).toContain("data-grain-scale");
		expect(viewer).toContain("data-grain-intensity");
		expect(viewer).toContain("data-crt-brightness");
		expect(viewer).toContain("data-crt-contrast");
		expect(viewer).toContain("data-crt-saturation");
		expect(viewer).toContain("--stompbox-viewer-background-color");
		expect(viewer).toContain("--stompbox-viewer-grid-color");
		expect(viewer).toContain("--stompbox-viewer-grid-opacity");
		expect(viewer).toContain(
			'"three": "/core/vendor/three/build/three.module.js"',
		);
		expect(viewer).toContain(
			'"@vessel-dsp/visual-effects": "/core/vendor/vessel-dsp/visual-effects/index.js"',
		);
		expect(viewer).toContain('src="/core/stompbox-glb-viewer.js"');

		const presetGroup = readRepoFile(
			"docs/src/components/StompboxPreviewPresetGroup.astro",
		);
		expect(presetGroup).toContain("type StompboxPreviewPreset");
		expect(presetGroup).toContain("data-stompbox-preview-preset-group");
		expect(presetGroup).toContain("data-stompbox-preset-select");
		expect(presetGroup).toContain("data-stompbox-presets");
		expect(presetGroup).toContain("data-stompbox-live-state-controls");
		expect(presetGroup).toContain("stompbox-preview-preset-group__live-state");
		expect(presetGroup).toContain("data-stompbox-effect-controls");
		expect(presetGroup).toContain('data-effect-toggle="toon"');
		expect(presetGroup).toContain('data-effect-toggle="grain"');
		expect(presetGroup).toContain('data-effect-toggle="glitch"');
		expect(presetGroup).toContain('data-effect-toggle="crt"');
		expect(presetGroup).toContain("backgroundColor?: string;");
		expect(presetGroup).toContain("gridColor?: string;");
		expect(presetGroup).toContain("gridOpacity?: number;");
		expect(presetGroup).toContain("toon?: boolean;");
		expect(presetGroup).toContain("toonEdgeColor?: string;");
		expect(presetGroup).toContain("grain?: boolean;");
		expect(presetGroup).toContain("grainScale?: number;");
		expect(presetGroup).toContain("grainIntensity?: number;");
		expect(presetGroup).toContain("crtBrightness?: number;");
		expect(presetGroup).toContain("crtContrast?: number;");
		expect(presetGroup).toContain("crtSaturation?: number;");
		expect(presetGroup).toContain("<slot />");

		const viewerRuntime = readRepoFile("docs/public/stompbox-glb-viewer.js");
		expect(viewerRuntime).toContain('import * as THREE from "three";');
		expect(viewerRuntime).toContain(
			'import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";',
		);
		expect(viewerRuntime).toContain(
			'import { OrbitControls } from "three/addons/controls/OrbitControls.js";',
		);
		expect(viewerRuntime).toContain("resolvePreviewEffectPreset");
		expect(viewerRuntime).toContain("createPreviewEffectPipeline");
		expect(viewerRuntime).toContain("VESSEL_PREVIEW_EFFECT_DEFAULTS");
		expect(viewerRuntime).toContain("THREE.OrthographicCamera");
		expect(viewerRuntime).toContain("frameOrthographicTopModel");
		expect(viewerRuntime).toContain("findEnclosureFrame");
		expect(viewerRuntime).toContain("applyDecalMaterial");
		expect(viewerRuntime).toContain("createDecalTexture");
		expect(viewerRuntime).toContain('decal.decalKind === "svg"');
		expect(viewerRuntime).toContain("createImageDecalTexture");
		expect(viewerRuntime).toContain('decal.decalKind === "image"');
		expect(viewerRuntime).toContain("ensureDecalUv");
		expect(viewerRuntime).toContain("TEXT_DECAL_UVS");
		expect(viewerRuntime).toContain("THREE.CanvasTexture");
		expect(viewerRuntime).toContain("THREE.TextureLoader");
		expect(viewerRuntime).toContain("colorizedSvg");
		expect(viewerRuntime).toContain("texture.flipY = false");
		expect(viewerRuntime).toContain("preserveDrawingBuffer: true");
		expect(viewerRuntime).toContain("applyFlatAppearanceColorMaterial");
		expect(viewerRuntime).toContain("renderColorMode");
		expect(viewerRuntime).toContain("THREE.MeshBasicMaterial");
		expect(viewerRuntime).toContain("DEFAULT_BACKGROUND_COLOR");
		expect(viewerRuntime).toContain("DEFAULT_GRID_COLOR");
		expect(viewerRuntime).toContain("DEFAULT_GRID_OPACITY");
		expect(viewerRuntime).toContain("DEFAULT_GRID_SIZE_PX = 24");
		expect(viewerRuntime).toContain("GLITCH_STRIP_WIDTH = 0.012");
		expect(viewerRuntime).toContain("VESSEL_PREVIEW_EFFECT_DEFAULTS");
		expect(viewerRuntime).toContain(
			"VESSEL_PREVIEW_EFFECT_DEFAULTS.toonEdgeColor",
		);
		expect(viewerRuntime).toContain(
			"VESSEL_PREVIEW_EFFECT_DEFAULTS.grainScale",
		);
		expect(viewerRuntime).toContain(
			"VESSEL_PREVIEW_EFFECT_DEFAULTS.grainIntensity",
		);
		expect(viewerRuntime).toContain(
			"VESSEL_PREVIEW_EFFECT_DEFAULTS.crtContrast",
		);
		expect(viewerRuntime).toContain(
			"uniforms.contrast.value = preset.crtContrast",
		);
		expect(viewerRuntime).toContain(
			"uniforms.saturation.value = preset.crtSaturation",
		);
		expect(viewerRuntime).toContain("previewBackgroundColor");
		expect(viewerRuntime).toContain("previewCrtBackgroundForPreset");
		expect(viewerRuntime).toContain(
			"initialPipeline.crtFragmentShader(CRTShader.fragmentShader)",
		);
		expect(viewerRuntime).toContain("crt.configure(effectPipeline)");
		expect(viewerRuntime).toContain("visualPreset");
		expect(viewerRuntime).not.toContain("stompboxCrtPreviewBackground");
		expect(viewerRuntime).not.toContain("const curvedBoundsClamp");
		expect(viewerRuntime).not.toContain(
			"function crtFragmentShaderWithOutputEncoding",
		);
		expect(viewerRuntime).toContain(
			"glitchIntervalSeconds: activePreset.glitchInterval",
		);
		expect(viewerRuntime).not.toContain("const DEFAULT_TOON_EDGE_COLOR");
		expect(viewerRuntime).not.toContain("const DEFAULT_GRAIN_SCALE");
		expect(viewerRuntime).not.toContain("const DEFAULT_GRAIN_INTENSITY");
		expect(viewerRuntime).toContain("GRAIN_INTENSITY_SCALE = 0.35");
		expect(viewerRuntime).toContain(
			"applyScreenGrainMaterials(model, visualPreset)",
		);
		expect(viewerRuntime).toContain("material.onBeforeCompile");
		expect(viewerRuntime).toContain("material.userData.screenGrainApplied");
		expect(viewerRuntime).toContain("gl_FragCoord.xy");
		expect(viewerRuntime).toContain("grainIntensity");
		expect(viewerRuntime).toContain("stompboxScreenGrainValue - 0.5");
		expect(viewerRuntime).not.toContain("max(gl_FragColor.rgb");
		expect(viewerRuntime).not.toContain("createGrainOverlayScene");
		expect(viewerRuntime).not.toContain(
			"applyGrainOverlay(renderer, grainOverlay, preset)",
		);
		expect(viewerRuntime).not.toContain("renderer.autoClear = false");
		expect(viewerRuntime).not.toContain("new THREE.PlaneGeometry(2, 2)");
		expect(viewerRuntime).toContain("THREE.MeshToonMaterial");
		expect(viewerRuntime).toContain("createToonGradientMap");
		expect(viewerRuntime).toContain("applyToonMaterials(model, visualPreset)");
		expect(viewerRuntime).toContain("material.userData.toonSourceMaterial");
		expect(viewerRuntime).toContain("applyPresetBackground(viewer, preset)");
		expect(viewerRuntime).toContain(
			'viewer.style.setProperty("--stompbox-viewer-background-color"',
		);
		expect(viewerRuntime).toContain(
			'viewer.style.setProperty("--stompbox-viewer-grid-color"',
		);
		expect(viewerRuntime).toContain(
			'viewer.style.setProperty("--stompbox-viewer-grid-opacity"',
		);
		expect(viewerRuntime).toContain(
			"renderer.setClearColor(new THREE.Color(DEFAULT_BACKGROUND_COLOR), 0)",
		);
		expect(viewerRuntime).toContain("alpha: true");
		expect(viewerRuntime).toContain("addCadLinework");
		expect(viewerRuntime).toContain("initPresetLinkedAssets");
		expect(viewerRuntime).toContain("initEffectToggleControls");
		expect(viewerRuntime).toContain("applyEffectToggleState");
		expect(viewerRuntime).toContain("stompbox-effect-controls-change");
		expect(viewerRuntime).toContain("[data-effect-toggle]");
		expect(viewerRuntime).toContain("updatePresetLinkedAssets");
		expect(viewerRuntime).toContain("parsePresetOptions");
		expect(viewerRuntime).toContain("presetSelectForViewer");
		expect(viewerRuntime).toContain("liveStatePanelForViewer");
		expect(viewerRuntime).toContain("liveStateStoreForViewer");
		expect(viewerRuntime).toContain("applyLiveStateToRegisteredViewers");
		expect(viewerRuntime).toContain(
			"return group !== null && group.querySelector",
		);
		expect(viewerRuntime).toContain("FOOTSWITCH_AUTO_RELEASE_MS");
		expect(viewerRuntime).toContain("FOOTSWITCH_ANIMATION_MS");
		expect(viewerRuntime).toContain("KNOB_LEFT_END_ROTATION_DEG = 135");
		expect(viewerRuntime).toContain("KNOB_ROTATION_SWEEP_DEG = -270");
		expect(viewerRuntime).toContain(
			"updateLiveStateAnimations(viewer, deltaMs)",
		);
		expect(viewerRuntime).toContain("simulateFootswitchTap");
		expect(viewerRuntime).toContain("startFootswitchPress");
		expect(viewerRuntime).toContain("releaseFootswitchPress");
		expect(viewerRuntime).toContain('button.addEventListener("pointerdown"');
		expect(viewerRuntime).toContain('button.addEventListener("pointerup"');
		expect(viewerRuntime).toContain('button.addEventListener("keydown"');
		expect(viewerRuntime).toContain('button.addEventListener("keyup"');
		expect(viewerRuntime).toContain("store.pressStartedAt");
		expect(viewerRuntime).toContain("store.releaseTimers");
		expect(viewerRuntime).toContain("footswitch.targetTravelMm");
		expect(viewerRuntime).toContain("footswitch.currentTravelMm");
		expect(viewerRuntime).toContain("localTravelForWorldMillimeters");
		expect(viewerRuntime).toContain("parentWorldScaleForLocalAxis");
		expect(viewerRuntime).toContain("footswitch.actuator.position");
		expect(viewerRuntime).not.toContain("footswitch.node.position");
		expect(viewerRuntime).toMatch(
			/return\s*\(?\s*KNOB_LEFT_END_ROTATION_DEG\s*\+\s*clamp01\(position\)\s*\*\s*KNOB_ROTATION_SWEEP_DEG\s*\)?;/,
		);
		expect(viewerRuntime).toMatch(
			/return\s+clamp01\(\s*\(rotationDeg\s*-\s*KNOB_LEFT_END_ROTATION_DEG\)\s*\/\s*KNOB_ROTATION_SWEEP_DEG,\s*\);/,
		);
		expect(viewerRuntime).toContain("updateFootswitchButton");
		expect(viewerRuntime).toContain("syncLedStateControls");
		expect(viewerRuntime).toContain("data-stompbox-led-toggle");
		expect(viewerRuntime).toContain("window.setTimeout");
		expect(viewerRuntime).toContain("store.state.latches");
		expect(viewerRuntime).toContain("store.state.leds.size === 1");
		expect(viewerRuntime).toContain("object.userData?.name === nodeName");
		expect(viewerRuntime).not.toContain("button.disabled = pressed");
		expect(viewerRuntime).toContain('input.type = "checkbox";');
		expect(viewerRuntime).toContain('input.setAttribute("role", "switch");');
		expect(viewerRuntime).toContain("loadPreset");
		expect(viewerRuntime).toContain('select.addEventListener("change"');
		expect(viewerRuntime).toContain(
			'viewer.closest("[data-stompbox-preview-preset-group]")',
		);
		expect(viewerRuntime).toContain("group?.dataset.stompboxPresets");
		expect(viewerRuntime).toContain("data-stompbox-drill-template-preview");
		expect(viewerRuntime).toContain("data-stompbox-drill-layout-download");
		expect(viewerRuntime).toContain(
			'const lineworkEnabled = viewer.dataset.linework === "true";',
		);
		expect(viewerRuntime).toContain(
			'const lineworkColor = viewer.dataset.lineworkColor ?? "#111827";',
		);
		expect(viewerRuntime).toContain(
			'const toonEnabled = viewer.dataset.toon === "true";',
		);
		expect(viewerRuntime).toContain(
			'const grainEnabled = viewer.dataset.grain === "true";',
		);
		expect(viewerRuntime).toMatch(
			/normalizePositiveNumber\(\s*viewer\.dataset\.grainScale,\s*VESSEL_PREVIEW_EFFECT_DEFAULTS\.grainScale,\s*\)/,
		);
		expect(viewerRuntime).toMatch(
			/normalizeUnitInterval\(\s*viewer\.dataset\.grainIntensity,\s*VESSEL_PREVIEW_EFFECT_DEFAULTS\.grainIntensity,\s*\)/,
		);
		expect(viewerRuntime).toContain("if (visualPreset.toon)");
		expect(viewerRuntime).toContain(
			"if (visualPreset.linework && !visualPreset.toon)",
		);
		expect(viewerRuntime).toContain("const TOON_OUTLINE_SCALE = 1.02;");
		expect(viewerRuntime).toContain(
			"addToonOutline(model, visualPreset.toonEdgeColor);",
		);
		expect(viewerRuntime).toContain("new THREE.Color(lineworkColor)");
		expect(viewerRuntime).toContain("THREE.EdgesGeometry");
		expect(viewerRuntime).toContain("THREE.LineSegments");
		expect(viewerRuntime).toMatch(
			/function\s+addToonOutline\s*\(\s*root,\s*outlineColor\s*=\s*VESSEL_PREVIEW_EFFECT_DEFAULTS\.toonEdgeColor\s*\)/,
		);
		expect(viewerRuntime).toContain("new THREE.MeshBasicMaterial");
		expect(viewerRuntime).toContain("side: THREE.BackSide");
		expect(viewerRuntime).toContain(
			"outline.scale.setScalar(TOON_OUTLINE_SCALE);",
		);
		expect(viewerRuntime).toContain(
			"outline.position.copy(center).multiplyScalar(1 - TOON_OUTLINE_SCALE);",
		);
		expect(viewerRuntime).toContain('outline.userData.kind = "toon-outline";');

		expect(
			existsSync(
				join(ROOT_DIR, "docs/public/vendor/three/build/three.module.js"),
			),
		).toBe(true);
		expect(
			existsSync(
				join(ROOT_DIR, "docs/public/vendor/three/build/three.core.js"),
			),
		).toBe(true);
		expect(
			existsSync(
				join(ROOT_DIR, "docs/public/vendor/three/addons/loaders/GLTFLoader.js"),
			),
		).toBe(true);
		expect(
			existsSync(
				join(ROOT_DIR, "docs/public/vendor/vessel-dsp/visual-effects/index.js"),
			),
		).toBe(true);
		expect(
			existsSync(
				join(
					ROOT_DIR,
					"docs/public/vendor/three/addons/controls/OrbitControls.js",
				),
			),
		).toBe(true);
		expect(
			existsSync(
				join(
					ROOT_DIR,
					"docs/public/vendor/three/addons/geometries/RoundedBoxGeometry.js",
				),
			),
		).toBe(true);
	});

	test("wires the rendered Control UI demo toggle to the status LED", () => {
		const brightOnState = controlUiRenderedExampleStateForMessage(
			{
				...controlUiRenderedExampleInitialState,
				bright: { kind: "switch", position: 1 },
			},
			{
				type: "control/set",
				controlId: "bright",
				value: { kind: "switch", position: 1 },
			},
		);
		expect(brightOnState.status).toEqual({
			kind: "led",
			on: true,
			intensity: 0.85,
		});

		const brightOffState = controlUiRenderedExampleStateForMessage(
			{
				...controlUiRenderedExampleInitialState,
				bright: { kind: "switch", position: 0 },
			},
			{
				type: "control/set",
				controlId: "bright",
				value: { kind: "switch", position: 0 },
			},
		);
		expect(brightOffState.status).toEqual({ kind: "led", on: false });
	});

	test("includes generated stompbox preview and drill layout example assets", () => {
		const topPreview = readRepoFile(
			"docs/public/examples/stompbox-mxr-style-preview-top.svg",
		);
		expect(topPreview).toContain("<svg");
		expect(topPreview).toContain("Stompbox preview top view");
		expect(topPreview).toContain("data-control-id");
		expect(topPreview).toContain(
			'transform="translate(54.2 55.75) rotate(90)"',
		);
		expect(topPreview).toContain(
			'transform="translate(6.3 55.75) rotate(-90)"',
		);
		expect(topPreview).not.toContain("label-led");
		expect(topPreview).not.toContain("READY");
		expect(topPreview).not.toContain("data-top-edge-projection");

		const drillPreview = readRepoFile(
			"docs/public/examples/stompbox-mxr-style-drill-template-preview.svg",
		);
		expect(drillPreview).toContain("<svg");
		expect(drillPreview).toContain("Stompbox drill template preview");
		expect(drillPreview).toContain("drill-hole-center-dot");
		expect(drillPreview).toContain(".hole{fill:none;");
		expect(drillPreview).not.toContain("READY");
		expect(drillPreview).not.toContain("#f97316");
		expect(drillPreview).not.toContain("#7c2d12");
		expect(drillPreview).not.toContain('fill="#faf5ff"');

		const layout = JSON.parse(
			readRepoFile("docs/public/examples/stompbox-mxr-style-drill-layout.json"),
		) as {
			schema?: string;
			holes?: readonly { partId?: string }[];
		};
		expect(layout.schema).toBe("stompbox-drill-layout/v1");
		expect(
			layout.holes?.filter(
				(hole) => hole.partId === "knob-mxr-style-fluted-small",
			),
		).toHaveLength(2);

		const bossDrillPreview = readRepoFile(
			"docs/public/examples/stompbox-boss-style-drill-template-preview.svg",
		);
		expect(bossDrillPreview).toContain("<svg");
		expect(bossDrillPreview).toContain("Stompbox drill template preview");
		const bossLayout = JSON.parse(
			readRepoFile(
				"docs/public/examples/stompbox-boss-style-drill-layout.json",
			),
		) as {
			schema?: string;
			holes?: readonly { partId?: string }[];
		};
		expect(bossLayout.schema).toBe("stompbox-drill-layout/v1");
		expect(
			bossLayout.holes?.filter((hole) => hole.partId === "knob-davies-1100"),
		).toHaveLength(2);

		expect(
			existsSync(
				join(
					ROOT_DIR,
					"docs/public/examples/stompbox-compact-1590a-drill-template-preview.svg",
				),
			),
		).toBe(false);
		expect(
			existsSync(
				join(
					ROOT_DIR,
					"docs/public/examples/stompbox-compact-1590a-drill-layout.json",
				),
			),
		).toBe(false);

		const glb = readRepoBytes(
			"docs/public/examples/stompbox-mxr-style-preview.glb",
		);
		expect(glb.subarray(0, 4).toString("utf8")).toBe("glTF");
		expect(glb.includes(Buffer.from("stateTargets"))).toBe(true);
		expect(glb.includes(Buffer.from("led-LED1"))).toBe(true);
		expect(glb.includes(Buffer.from("switch-SW1"))).toBe(true);
		expect(glb.includes(Buffer.from("knob-indicator-knob-GAIN"))).toBe(false);
		expect(glb.includes(Buffer.from("knob-indicator-knob-LEVEL"))).toBe(false);
		expect(glb.includes(Buffer.from("label-led"))).toBe(false);

		const bossGlb = readRepoBytes(
			"docs/public/examples/stompbox-boss-style-preview.glb",
		);
		expect(bossGlb.subarray(0, 4).toString("utf8")).toBe("glTF");
		expect(bossGlb.includes(Buffer.from("stateTargets"))).toBe(true);
		expect(bossGlb.includes(Buffer.from("led-status"))).toBe(true);
		expect(bossGlb.includes(Buffer.from("switch-bypass"))).toBe(true);
		expect(bossGlb.includes(Buffer.from("#fae464"))).toBe(true);
		expect(bossGlb.includes(Buffer.from("part-knob-RATE"))).toBe(true);
		expect(bossGlb.includes(Buffer.from("label-led"))).toBe(false);

		expect(
			existsSync(
				join(
					ROOT_DIR,
					"docs/public/examples/stompbox-compact-1590a-preview.glb",
				),
			),
		).toBe(false);
	});

	test("includes a Pro Co Rat schematic example backed by the LiveSPICE fixture", () => {
		const examplesPage = readRepoFile(
			"docs/src/content/docs/examples/pro-co-rat.mdx",
		);
		expect(examplesPage).toContain("title: Pro Co Rat Schematic");
		expect(examplesPage).toContain(
			"tests/fixtures/schx/livespice-examples/Pro Co Rat.schx",
		);
		expect(examplesPage).toContain("/core/examples/pro-co-rat-schematic.svg");
		expect(examplesPage).toContain("LM308");
		expect(examplesPage).toContain("1N914");
		expect(examplesPage).toContain("hard clipping");
		expect(examplesPage).toContain("tone/filter network");
		expect(examplesPage).toContain("JFET buffer");
		expect(examplesPage).toContain("parseCircuitDocumentFile");
		expect(examplesPage).toContain("serializeCircuitJsonDocument");
		expect(examplesPage).toContain("## VDSP source preview");
		expect(examplesPage).toContain('filename: "Pro Co Rat.vdsp"');
		expect(examplesPage).toContain("```yaml");
		expect(examplesPage).toContain("schema: circuit-interchange/v2");
		expect(examplesPage).toContain("format: interchange");
		expect(examplesPage).toContain("name: X1");
		expect(examplesPage).toContain("PartNumber: LM308");
		expect(examplesPage).toContain('PartNumber: "1N914"');
		expect(examplesPage).toContain("The preview is intentionally excerpted");
		expect(examplesPage).toContain("## Control panel from VDSP");
		expect(examplesPage).toContain(
			"Yes. Use `extractPanel(document)` from `@vessel-dsp/core`.",
		);
		expect(examplesPage).toContain("extractPanel");
		expect(examplesPage).toContain("const panel = extractPanel(vdspDocument);");
		expect(examplesPage).toContain('["Distortion", "Tone", "Volume"]');
		expect(examplesPage).toContain('"jacks": ["V1", "S1"]');
		expect(examplesPage).toContain("`V1` has the role `input`");
		expect(examplesPage).toContain("movePanelElement");
		expect(examplesPage).toContain('elementId: "tone-knob"');
		expect(examplesPage).toContain("centerMm: { x: 12, y: -18 }");
		expect(examplesPage).toContain(
			'serializeCircuitDocumentFile(movedDocument, { format: "vdsp" })',
		);

		const svg = readRepoFile("docs/public/examples/pro-co-rat-schematic.svg");
		expect(svg).toContain("<svg");
		expect(svg).toContain("Pro Co Rat");
		expect(svg).toContain("LM308");
		expect(svg).toContain("1N914");
		expect(svg).toContain("Tone / Filter");
	});

	test("documents programs, firmware rules, terminal roles, and power topology", () => {
		const programsPage = readRepoFile(
			"docs/src/content/docs/formats/programs-and-firmware.mdx",
		);
		expect(programsPage).toContain("title: Programs and Firmware");
		expect(programsPage).toContain("ComponentProgram");
		expect(programsPage).toContain("ProgramRouter");
		expect(programsPage).toContain("ProgramParameter");
		expect(programsPage).toContain("ProgramTapLaw");
		expect(programsPage).toContain("ComponentController");
		expect(programsPage).toContain("ControllerPin");
		expect(programsPage).toContain("scannedBy");
		expect(programsPage).toContain("read: tapped");
		expect(programsPage).toContain("highAt");
		expect(programsPage).toContain("toggledBy");
		expect(programsPage).toContain("parameter: feedback");
		expect(programsPage).toContain("terminal-role-illegal");
		expect(programsPage).toContain("classifyDeviceTerminalRole");
		expect(programsPage).toContain("isLegalTerminalRole");
		expect(programsPage).toContain("resolveComponentTerminalRoles");
		expect(programsPage).toContain("CircuitPowerDomain");
		expect(programsPage).toContain("CircuitPowerRailBinding");
		expect(programsPage).toContain("circuit-power/v1");
		expect(programsPage).not.toMatch(/playground|workbench|custom editor/i);

		const chainReadme = readRepoFile("packages/chain/README.md");
		expect(chainReadme).toContain("ConvNet");
	});

	test("documents the compiler and runtime guides", () => {
		const astroConfig = readRepoFile("astro.config.mjs");
		expect(astroConfig).toContain('"packages/compiler/src/index.ts"');
		expect(astroConfig).toContain('"packages/runtime/src/index.ts"');
		expect(astroConfig).toContain('label: "Compiler"');
		expect(astroConfig).toContain('link: "/guides/compiler/"');
		expect(astroConfig).toContain('label: "Runtime"');
		expect(astroConfig).toContain('link: "/guides/runtime/"');

		const compilerPage = readRepoFile(
			"docs/src/content/docs/guides/compiler.mdx",
		);
		expect(compilerPage).toContain("title: Compiler");
		expect(compilerPage).toContain("## Supply stamps");
		expect(compilerPage).toContain("resolveSupplyStamps");
		expect(compilerPage).toContain("pedalPartCatalog");
		expect(compilerPage).toContain("emptyRegistry: 74/121");
		expect(compilerPage).toContain("ambiguous-stamp");
		expect(compilerPage).not.toMatch(/playground|workbench|custom editor/i);

		const runtimePage = readRepoFile(
			"docs/src/content/docs/guides/runtime.mdx",
		);
		expect(runtimePage).toContain("title: Runtime");
		expect(runtimePage).toContain("## Supply control");
		expect(runtimePage).toContain("ReferenceRuntime");
		expect(runtimePage).toContain("supplyRebuilds");
		expect(runtimePage).toContain("admissionVerdict");
		expect(runtimePage).toContain("supplyGroundConflicts");
		expect(runtimePage).toContain("prepare(sampleRate) was never called");
		expect(runtimePage).not.toMatch(/playground|workbench|custom editor/i);

		const landingPage = readRepoFile("docs/src/content/docs/index.mdx");
		expect(landingPage).toContain("/core/guides/compiler/");
		expect(landingPage).toContain("/core/guides/runtime/");
	});

	test("documents the .vdsp interface blocks, vocabulary, and board files", () => {
		const astroConfig = readRepoFile("astro.config.mjs");
		for (const entry of [
			'label: "VDSP Interface and Panel"',
			'link: "/formats/interface/"',
			'label: "Circuit Vocabulary"',
			'link: "/formats/vocabulary/"',
			'label: "Board Files"',
			'link: "/formats/boards/"',
			'link: "/formats/vero/"',
			'link: "/formats/perf/"',
			'link: "/formats/pcb/"',
		]) {
			expect(astroConfig).toContain(entry);
		}
		expect(astroConfig).not.toContain("generated-3d-previews");

		const formatsPage = readRepoFile("docs/src/content/docs/formats/index.mdx");
		expect(formatsPage).toContain(".dchxml");
		expect(formatsPage).toContain("convertDipTrace");
		expect(formatsPage).toContain("/core/formats/interface/");
		expect(formatsPage).toContain("/core/formats/vocabulary/");
		expect(formatsPage).toContain("/core/formats/boards/");

		// The file-reading GLB validators are only in the Node entry.
		const stompboxGuide = readRepoFile(
			"docs/src/content/docs/guides/stompbox.mdx",
		);
		expect(stompboxGuide).toContain('} from "@vessel-dsp/stompbox/node";');
		expect(stompboxGuide).not.toMatch(
			/validateStompboxGlbAssetFile,[^}]*\} from "@vessel-dsp\/stompbox";/,
		);

		const landingPage = readRepoFile("docs/src/content/docs/index.mdx");
		expect(landingPage).toContain("/core/formats/boards/");
		expect(landingPage).not.toMatch(/\(version \d/);
		expect(landingPage).not.toMatch(/3D preview/i);

		for (const [path, title] of [
			[
				"docs/src/content/docs/formats/interface.mdx",
				"VDSP Interface and Panel",
			],
			["docs/src/content/docs/formats/vocabulary.mdx", "Circuit Vocabulary"],
		] as const) {
			const page = readRepoFile(path);
			expect(page).toContain(`title: ${title}`);
			expect(page).not.toMatch(/playground|workbench|custom editor/i);
		}
	});

	test("documents the board files without pointing at private code", () => {
		const pages = {
			boards: readRepoFile("docs/src/content/docs/formats/boards.mdx"),
			vero: readRepoFile("docs/src/content/docs/formats/vero.mdx"),
			perf: readRepoFile("docs/src/content/docs/formats/perf.mdx"),
			pcb: readRepoFile("docs/src/content/docs/formats/pcb.mdx"),
		};

		expect(pages.boards).toContain("title: Board Files");
		expect(pages.vero).toContain("title: Veroboard files (.vero)");
		expect(pages.perf).toContain("title: Perfboard files (.perf)");
		expect(pages.pcb).toContain("title: PCB files (.pcb)");

		// The overview names every kind, sidecar format, and the hash version.
		for (const text of [
			"vero-board-meta/v1",
			"perf-board-meta/v1",
			"pcb-board-meta/v1",
			"circuit-hash/v1",
			"/core/formats/vero/",
			"/core/formats/perf/",
			"/core/formats/pcb/",
		]) {
			expect(pages.boards).toContain(text);
		}
		expect(pages.vero).toContain("`VERO <C>x<R>");
		expect(pages.perf).toContain("PERF <cols>x<rows>");
		expect(pages.pcb).toContain("PCB/v1");

		for (const [name, page] of Object.entries(pages)) {
			// Core reads none of these files, and the pages say so.
			expect(page, name).toContain("`@vessel-dsp/core` does not read");
			// The editor is named plainly, and the private repo and package are not.
			expect(page, name).not.toMatch(/VesselDSP Lab/);
			expect(page, name).not.toMatch(
				/website-pcb|github\.com\/vessel-dsp\/(website|board)|@vessel-dsp\/board|\bWP-?\d|work.?package/i,
			);
			expect(page, name).not.toMatch(/playground|workbench|custom editor/i);
		}
	});

	test("the interface page's example parses, extracts, and round-trips", () => {
		const page = readRepoFile("docs/src/content/docs/formats/interface.mdx");
		const example = /```yaml\n([\s\S]*?)```/.exec(page)?.[1];
		expect(example).toBeDefined();
		const document = parseCircuitDocumentFile(
			`${example}${INTERFACE_EXAMPLE_TAIL}`,
			{ filename: "interface-demo.vdsp" },
		);

		expect(document.device?.kind).toBe("audio-pedal");
		expect(document.controlContexts?.map((context) => context.id)).toEqual([
			"performance",
		]);
		expect(document.controlInterfaces?.[0]?.role).toBe("expression");
		expect(document.controlOutputs?.[0]?.switchMode).toBe("momentary");

		const extracted = extractDeviceInterface(document);
		const provenanceById = Object.fromEntries(
			extracted.controls.map((control) => [control.id, control.provenance]),
		);
		expect(provenanceById).toEqual({
			drive: "vdsp-declared",
			DRIVE: "source-inferred",
			IN: "source-inferred",
			OUT: "source-inferred",
			EXP: "control-interface-declared",
		});
		expect(extracted.diagnostics).toEqual([]);
		expect(extracted.placement?.faces[0]?.id).toBe("top");
		expect(
			validateDocument(document).filter((issue) => issue.severity === "error"),
		).toEqual([]);

		const again = parseCircuitDocumentFile(
			serializeVdspCircuitDocument(document),
			{ filename: "again.vdsp" },
		);
		expect(again.deviceInterface).toEqual(document.deviceInterface);
		expect(again.controlGroups).toEqual(document.controlGroups);
		expect(again.controlOutputs).toEqual(document.controlOutputs);
		expect(again.panel).toEqual(document.panel);

		// The page says a flow-style sequence is refused.
		expect(() =>
			parseCircuitDocumentFile(
				(example ?? "").replace(
					"contextIds:\n      - performance",
					"contextIds: [performance]",
				) + INTERFACE_EXAMPLE_TAIL,
				{ filename: "flow.vdsp" },
			),
		).toThrow("contextIds: expected array");
	});

	test("the vocabulary page matches the validators", () => {
		const component = (kind: string, properties: Record<string, unknown>) =>
			({
				id: "X1",
				kind,
				name: "X1",
				origin: { x: 0, y: 0 },
				rotation: 0,
				flipped: false,
				terminals: [],
				properties,
			}) as unknown as Component;
		const taperCodes = (properties: Record<string, unknown>) =>
			collectTaperIssues(component("potentiometer", properties)).map(
				(issue) => issue.code,
			);

		expect([...POTENTIOMETER_TAPERS]).toEqual([
			"linear",
			"log",
			"reverse-log",
			"reverse-linear",
			"s-curve",
			"stepped",
			"custom",
		]);
		expect(taperCodes({ Sweep: "Logarithmic" })).toEqual([
			"taper-property-superseded",
		]);
		expect(taperCodes({ Taper: "A" })).toEqual(["taper-unrecognized"]);
		expect(taperCodes({ Taper: "audio" })).toEqual(["taper-unrecognized"]);
		expect(taperCodes({ Taper: "Unknown" })).toEqual(["taper-states-absence"]);
		expect(taperCodes({ Taper: "trim" })).toEqual(["taper-not-a-law"]);
		expect(taperCodes({ Taper: "ReverseLog" })).toEqual([]);
		expect(taperCodes({ Taper: "reverse_log" })).toEqual([]);

		const table = {
			source: "bench sweep of the specimen pot",
			points: [
				{ position: 0, fraction: 0 },
				{ position: 0.5, fraction: 0.18 },
				{ position: 1, fraction: 1 },
			],
		};
		expect(invalidTaperTableReason(table)).toBeNull();
		expect(invalidTaperTableReason({ points: table.points })).not.toBeNull();

		const polarity = (properties: Record<string, unknown>, kind = "bjt") =>
			collectPolarityIssues(component(kind, properties)).map(
				(issue) => `${issue.code}:${issue.severity}`,
			);
		expect(polarity({ Type: "NPN" })).toEqual([
			"polarity-property-superseded:warning",
		]);
		expect(polarity({})).toEqual(["polarity-missing:warning"]);
		expect(polarity({ Polarity: "n-channel" })).toEqual([
			"polarity-wrong-kind:error",
		]);
		expect(polarity({ Polarity: "npn" })).toEqual([]);
		expect(polarity({ Polarity: "n-channel" }, "jfet")).toEqual([]);

		expect([...LED_INDICATOR_COLOURS]).toEqual([
			"red",
			"yellow",
			"green",
			"blue",
			"white",
		]);
		expect([...WINDING_ROLES]).toEqual([
			"primary",
			"secondary",
			"hv",
			"filament",
			"rectifier-heater",
			"bias",
			"low-voltage",
			"auxiliary",
			"drive",
			"pickup",
		]);

		const terminal = (name: string, role: string) => ({
			name,
			role,
			node: 1,
			position: { x: 0, y: 0 },
		});
		const dualDiode = {
			...component("diode", {}),
			id: "D1",
			terminals: [
				terminal("a1", "anode"),
				terminal("a2", "anode"),
				terminal("k", "cathode"),
			],
			devices: [
				{ id: "first", terminals: ["a1", "k"] },
				{ id: "second", terminals: ["a2", "k"] },
			],
		} as unknown as Component;
		expect(validateComponentDevices(dualDiode)).toEqual([]);
		expect(componentDevices(dualDiode).map((device) => device.id)).toEqual([
			"first",
			"second",
		]);
		expect(
			validateComponentDevices({
				...dualDiode,
				devices: [{ id: "first", terminals: ["a1", "nope"] }],
			} as unknown as Component).map(
				(issue) => `${issue.code}:${issue.severity}`,
			),
		).toContain("component-device-terminal-unknown:error");

		const transformer = {
			...component("transformer", {}),
			id: "T1",
			terminals: [
				terminal("p1", "winding"),
				terminal("p2", "winding"),
				terminal("s1", "winding"),
				terminal("s2", "winding"),
			],
			windings: [
				{ id: "pri", role: "primary", terminals: ["p1", "p2"] },
				{ id: "sec", role: "secondary", terminals: ["s1", "s2"] },
			],
		} as unknown as Component;
		expect(validateComponentWindings(transformer)).toEqual([]);
		expect(
			validateComponentWindings({
				...transformer,
				windings: [
					{ id: "a", role: "primary", terminals: ["p1", "p2"] },
					{ id: "b", role: "secondary", terminals: ["p2", "s1"] },
				],
			} as unknown as Component).map((issue) => issue.code),
		).toContain("winding-terminal-shared");
	});

	test("the Pro Co Rat page matches what core returns", () => {
		const source = readFileSync(
			join(ROOT_DIR, "tests/fixtures/schx/livespice-examples/Pro Co Rat.schx"),
			"utf8",
		);
		const vdsp = convertCircuitDocumentFile(source, {
			inputFilename: "Pro Co Rat.schx",
			outputFormat: "vdsp",
			outputFilename: "Pro Co Rat.vdsp",
		});
		const document = parseCircuitDocumentFile(vdsp, {
			filename: "Pro Co Rat.vdsp",
		});
		const panel = extractPanel(document);
		expect(panel.knobs.map((knob) => knob.id)).toEqual([
			"Distortion",
			"Tone",
			"Volume",
		]);
		expect(
			panel.knobs.map((knob) => [knob.taper, knob.defaultPosition]),
		).toEqual([
			["log", 0.5],
			["log", 0.5],
			["log", 0.5],
		]);
		expect(panel.jacks.map((jack) => [jack.id, jack.role])).toEqual([
			["V1", "input"],
			["S1", "output"],
		]);
		expect(panel.switches).toEqual([]);
		expect(panel.leds).toEqual([]);
		expect(
			validateDocument(document).map((issue) => [
				issue.code,
				issue.componentId,
			]),
		).toEqual([
			["taper-property-superseded", "Distortion"],
			["taper-property-superseded", "Tone"],
			["taper-property-superseded", "Volume"],
		]);
		expect(
			serializeCircuitJsonDocument(
				parseCircuitDocumentFile(source, { filename: "Pro Co Rat.schx" }),
			).warnings,
		).toHaveLength(2);

		const page = readRepoFile("docs/src/content/docs/examples/pro-co-rat.mdx");
		expect(page).toContain("taper-property-superseded");
		expect(page).toContain("two");
	});
});
