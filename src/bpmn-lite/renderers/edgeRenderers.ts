import type {
    BpmnElement,
    BpmnPosition,
    BpmnSequenceFlow,
} from '../types.js';
import { type FlowLabelContext, placeFlowLabel } from './flowLabelPlacement.js';
import { computeOrthogonalRoute, waypointsToPathD } from './routing.js';
import { SVG_NS, svgEl } from './svg.js';

/**
 * SequenceFlow renderer.
 *
 * Reads the flow's source + target elements (the editor resolves the
 * ids before calling) + the flow's optional manual waypoints +
 * paints a single `<path>` with the `marker-end` attribute pointing
 * at a per-editor `<defs>`-mounted arrowhead. Returns the root `<g>`
 * the editor appends into the flows group.
 *
 * **Two paint paths**:
 *  - **Manual waypoints** (`flow.waypoints` set) -- the editor's
 *    user has explicitly routed the edge; we paint exactly what
 *    they set. The auto-router is bypassed.
 *  - **Auto-routed** (`flow.waypoints` absent or empty) -- the
 *    {@link computeOrthogonalRoute} algorithm produces a 4-waypoint
 *    Z-route from source-edge to target-edge.
 *
 * **Default-flow marker**: when `flow.isDefault === true` the
 * renderer adds a small diagonal "/" marker near the source-exit
 * waypoint (BPMN convention for the exclusive-gateway default
 * outgoing flow). The marker is a short `<path>` perpendicular to
 * the flow's first segment, ~6 px long.
 *
 * **Label**: the flow's name (`flow.label`), never its condition (the condition lives in the properties). It is
 * placed beside the route, clear of the shapes, the other flows and the labels already placed when the editor passes
 * them in `labels`; without them, at the middle of the route's longest segment.
 */
export type EdgeRenderer = (
    flow: BpmnSequenceFlow,
    source: BpmnElement,
    target: BpmnElement,
    doc: Document,
    markerEndUrl: string,
    labels?: FlowLabelContext,
) => SVGGElement;

/**
 * Resolve the waypoint chain for a flow -- manual override if the
 * model carries one, else the auto-router output. Always returns
 * at least the source-exit + target-entry points (the auto-router
 * guarantees 4 points; manual waypoints with fewer than 2 entries
 * fall back to auto-routing because there's no geometry to paint
 * otherwise).
 */
export function resolveWaypoints(
    flow: BpmnSequenceFlow,
    source: BpmnElement,
    target: BpmnElement,
): BpmnPosition[] {
    if (flow.waypoints !== undefined && flow.waypoints.length >= 2) {
        return [...flow.waypoints];
    }
    return computeOrthogonalRoute(source, target);
}

/**
 * Paint the default-flow "/" marker -- a short diagonal at the
 * source-exit waypoint, oriented perpendicular to the first
 * segment. Mounted as a sibling `<path>` inside the flow's `<g>`
 * so CSS can target it independently of the main path.
 */
function appendDefaultMarker(
    g: SVGGElement,
    doc: Document,
    waypoints: ReadonlyArray<BpmnPosition>,
): void {
    if (waypoints.length < 2) return;
    const p0 = waypoints[0]!;
    const p1 = waypoints[1]!;
    // Vector along the first segment.
    const dx = p1.x - p0.x;
    const dy = p1.y - p0.y;
    const len = Math.hypot(dx, dy);
    if (len === 0) return;
    // Unit-perpendicular (rotate 90 deg CCW).
    const px = -dy / len;
    const py = dx / len;
    // Marker centered ~6 px along the segment past p0, total length 8 px.
    const cx = p0.x + (dx / len) * 8;
    const cy = p0.y + (dy / len) * 8;
    const half = 4;
    const x1 = cx - px * half;
    const y1 = cy - py * half;
    const x2 = cx + px * half;
    const y2 = cy + py * half;
    const marker = svgEl(doc, 'path', {
        d: `M ${x1},${y1} L ${x2},${y2}`,
    });
    marker.classList.add('coolms-designer__bpmn-flow-default-marker');
    g.appendChild(marker);
}

/**
 * The single default flow renderer. Painted into the
 * editor's flows group; the editor passes the marker URL so the
 * arrowhead `<defs>` reference is per-instance unique.
 *
 * **Label** -- the flow's name, when it has one: the branch an author reads ("Verified?" -> "Yes"), never the
 * raw condition expression, which the properties show. Placed clear of shapes and other flows (see
 * {@link placeFlowLabel}).
 */
export const renderSequenceFlow: EdgeRenderer = (
    flow,
    source,
    target,
    doc,
    markerEndUrl,
    labels,
) => {
    const g = doc.createElementNS(SVG_NS, 'g') as SVGGElement;
    g.classList.add(
        'coolms-designer__bpmn-flow',
        'coolms-designer__bpmn-sequence-flow',
    );
    g.setAttribute('data-flow-id', flow.id);
    g.setAttribute('data-flow-source', flow.source);
    g.setAttribute('data-flow-target', flow.target);

    const waypoints = resolveWaypoints(flow, source, target);
    const d = waypointsToPathD(waypoints);
    const path = svgEl(doc, 'path', {
        d,
        'marker-end': markerEndUrl,
    });
    path.classList.add('coolms-designer__bpmn-flow-path');
    // The path is the click target for interactions; the
    // marker stroke + per-segment thickness live in CSS.
    g.appendChild(path);

    if (flow.isDefault === true) {
        appendDefaultMarker(g, doc, waypoints);
    }

    appendFlowLabel(g, doc, flow, waypoints, labels);

    return g;
};

/**
 * Paint the flow's name beside its route, where {@link placeFlowLabel} finds room. A flow with no name (or only
 * blanks) has no label; its condition is never drawn here.
 */
function appendFlowLabel(
    g: SVGGElement,
    doc: Document,
    flow: BpmnSequenceFlow,
    waypoints: ReadonlyArray<BpmnPosition>,
    labels: FlowLabelContext | undefined,
): void {
    const name = flow.label?.trim() ?? '';
    const box = placeFlowLabel(name, waypoints, labels);
    if (box === null) return;
    const text = svgEl(doc, 'text', {
        x: `${box.x + box.width / 2}`,
        y: `${box.y + box.height - 3}`,
        'text-anchor': 'middle',
    });
    text.classList.add('coolms-designer__bpmn-flow-label');
    text.textContent = name;
    g.appendChild(text);
}

/**
 * The DOM id of the arrowhead `<marker>` mounted into the editor's
 * `<defs>`. Suffixed with the editor's per-instance counter so two
 * editors sharing a document don't collide.
 */
export function arrowheadMarkerId(instanceId: number): string {
    return `coolms-designer-arrowhead-${instanceId}`;
}

/**
 * Build the arrowhead `<marker>` element + return it ready for
 * insertion into the editor's `<defs>`. The marker uses
 * `orient="auto-start-reverse"` so it points along the path's end
 * tangent; `refX` is set to the marker tip so the arrowhead's
 * point sits exactly at the path's endpoint (otherwise the tip
 * would land past the endpoint).
 */
export function buildArrowheadMarker(
    doc: Document,
    instanceId: number,
): SVGMarkerElement {
    const marker = svgEl(doc, 'marker', {
        id: arrowheadMarkerId(instanceId),
        viewBox: '0 0 10 10',
        refX: '9',
        refY: '5',
        markerWidth: '10',
        markerHeight: '10',
        orient: 'auto-start-reverse',
    });
    marker.classList.add('coolms-designer__bpmn-arrowhead');
    const tri = svgEl(doc, 'path', {
        d: 'M 0 0 L 10 5 L 0 10 Z',
    });
    marker.appendChild(tri);
    return marker;
}
