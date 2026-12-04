/**
 * @module @4diac/web/features/mesh-editor/lib/wireRouter
 * @description Motor puro de roteamento ortogonal coordenado para fios de eventos e dados no canvas IEC 61499.
 * Implementa desvio de obstáculos via A* em grafo de visibilidade, separação automática em trilhas paralelas,
 * detecção de junções (fan-out) e cruzamentos com arcos de salto, além de manipulação manual de quebras.
 */

export const WIRE_GRID_SIZE = 8;
export const OBSTACLE_MARGIN = 16;
export const PORT_STUB_LENGTH = 20;
export const LANE_SPACING = 12;
export const CORNER_RADIUS = 6;
export const HOP_RADIUS = 5;

const BEND_PENALTY = 48;
const CROSSING_PENALTY = 480;
const OVERLAP_PENALTY = 12000;
const OVERLAP_PER_PX = 20;
const OBSTACLE_FALLBACK_PENALTY = 250000;
const CLEARANCE_PENALTY = 1800;
const ASTAR_HEURISTIC_WEIGHT = 2.2;
const FULL_MAX_ASTAR_EXPANSIONS = 2600;
const FAST_MAX_ASTAR_EXPANSIONS = 160;
const FULL_MAX_GRID_LINES = 36;
const FAST_MAX_GRID_LINES = 20;

const MAX_STATE_BUFFER = FULL_MAX_GRID_LINES * FULL_MAX_GRID_LINES * 3;
const sharedGScore = new Float64Array(MAX_STATE_BUFFER);
const sharedParent = new Int32Array(MAX_STATE_BUFFER);
const sharedClosed = new Uint8Array(MAX_STATE_BUFFER);

export interface ComputeWireRoutesOptions {
    mode?: "full" | "fast";
    previousRoutes?: Map<string, WireRouteResult>;
    dirtyNodeIds?: ReadonlySet<string>;
    dirtyEdgeIds?: ReadonlySet<string>;
}

export interface Point {
    x: number;
    y: number;
}

export type WireSide = "left" | "right" | "top" | "bottom";

export interface ObstacleRect {
    id: string;
    x: number;
    y: number;
    width: number;
    height: number;
}

export interface WireSegment {
    index: number;
    p1: Point;
    p2: Point;
    orientation: "horizontal" | "vertical";
    length: number;
    midPoint: Point;
    draggable: boolean;
}

export interface WireRouteInput {
    id: string;
    sourceNodeId: string;
    targetNodeId: string;
    sourceHandle?: string | null;
    targetHandle?: string | null;
    source: Point;
    target: Point;
    sourceSide: WireSide;
    targetSide: WireSide;
    waypoints?: Point[];
}

export interface WireCrossing {
    x: number;
    y: number;
    segmentIndex: number;
}

export interface WireRouteResult {
    edgeId: string;
    points: Point[];
    segments: WireSegment[];
    crossings: WireCrossing[];
    junctions: Point[];
    svgPath: string;
    labelPosition: Point;
    isManual: boolean;
}

interface InternalSegmentRef {
    edgeId: string;
    sourceKey: string;
    targetKey: string;
    isManual: boolean;
    segIndex: number;
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    isHorizontal: boolean;
}

interface RoutedWireState {
    input: WireRouteInput;
    sourceKey: string;
    targetKey: string;
    sourceStub: Point;
    targetStub: Point;
    points: Point[];
    isManual: boolean;
    reused?: boolean;
}

interface FlatObstacle {
    id: string;
    rx1: number;
    rx2: number;
    ry1: number;
    ry2: number;
    sx1: number;
    sx2: number;
    sy1: number;
    sy2: number;
}

interface FlatHorizSeg {
    y: number;
    minX: number;
    maxX: number;
    sharedPort: boolean;
}

interface FlatVertSeg {
    x: number;
    minY: number;
    maxY: number;
    sharedPort: boolean;
}

interface AxisBounds {
    min: number;
    max: number;
}

/**
 * Arredonda uma coordenada escalar para o múltiplo mais próximo da grade do editor.
 */
export function snapToWireGrid(val: number, grid: number = WIRE_GRID_SIZE): number {
    if (!Number.isFinite(val)) return 0;
    return Math.round(val / grid) * grid;
}

function getSourceKey(input: Pick<WireRouteInput, "sourceNodeId" | "sourceHandle">): string {
    return `${input.sourceNodeId}::${input.sourceHandle ?? "default"}`;
}

function getTargetKey(input: Pick<WireRouteInput, "targetNodeId" | "targetHandle">): string {
    return `${input.targetNodeId}::${input.targetHandle ?? "default"}`;
}

function pointsClose(a: Point, b: Point, eps: number = 0.5): boolean {
    return Math.abs(a.x - b.x) <= eps && Math.abs(a.y - b.y) <= eps;
}

function expandRect(rect: ObstacleRect, margin: number): ObstacleRect {
    return {
        id: rect.id,
        x: rect.x - margin,
        y: rect.y - margin,
        width: rect.width + margin * 2,
        height: rect.height + margin * 2,
    };
}

/**
 * Remove vértices duplicados consecutivos e pontos colineares redundantes de uma polilinha ortogonal.
 */
export function simplifyOrthogonalPoints(points: Point[]): Point[] {
    if (points.length === 0) return [];
    const deduped: Point[] = [{ x: points[0].x, y: points[0].y }];
    for (let i = 1; i < points.length; i++) {
        const pt = points[i];
        if (!pointsClose(pt, deduped[deduped.length - 1], 0.5)) {
            deduped.push({ x: pt.x, y: pt.y });
        }
    }
    if (deduped.length <= 2) return deduped;

    const simplified: Point[] = [deduped[0]];
    for (let i = 1; i < deduped.length - 1; i++) {
        const prev = simplified[simplified.length - 1];
        const curr = deduped[i];
        const next = deduped[i + 1];

        const collinearX =
            Math.abs(prev.x - curr.x) <= 0.5 && Math.abs(curr.x - next.x) <= 0.5;
        const collinearY =
            Math.abs(prev.y - curr.y) <= 0.5 && Math.abs(curr.y - next.y) <= 0.5;

        if (!collinearX && !collinearY) {
            simplified.push(curr);
        }
    }
    simplified.push(deduped[deduped.length - 1]);
    return simplified;
}

/**
 * Verifica se um segmento axial (`p1 -> p2`) cruza o interior de um retângulo obstáculo.
 */
export function segmentIntersectsRectInterior(
    p1: Point,
    p2: Point,
    rect: ObstacleRect,
    eps: number = 1
): boolean {
    const rx1 = rect.x + eps;
    const rx2 = rect.x + rect.width - eps;
    const ry1 = rect.y + eps;
    const ry2 = rect.y + rect.height - eps;
    if (rx1 >= rx2 || ry1 >= ry2) return false;

    const minX = Math.min(p1.x, p2.x);
    const maxX = Math.max(p1.x, p2.x);
    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);

    if (Math.abs(p1.y - p2.y) <= 0.5) {
        const y = (p1.y + p2.y) / 2;
        return y > ry1 && y < ry2 && maxX > rx1 && minX < rx2;
    }

    if (Math.abs(p1.x - p2.x) <= 0.5) {
        const x = (p1.x + p2.x) / 2;
        return x > rx1 && x < rx2 && maxY > ry1 && minY < ry2;
    }

    return maxX > rx1 && minX < rx2 && maxY > ry1 && minY < ry2;
}

function getSideVector(side: WireSide): Point {
    switch (side) {
        case "left":
            return { x: -1, y: 0 };
        case "right":
            return { x: 1, y: 0 };
        case "top":
            return { x: 0, y: -1 };
        case "bottom":
            return { x: 0, y: 1 };
    }
}

/**
 * Projeta o stub de saída/entrada de uma porta evitando colidir com blocos vizinhos muito próximos.
 */
export function computeSafePortStub(
    port: Point,
    side: WireSide,
    ownNodeId: string,
    obstacles: ObstacleRect[],
    stubLength: number = PORT_STUB_LENGTH
): Point {
    const dir = getSideVector(side);
    let maxLen = stubLength;

    for (const obs of obstacles) {
        if (obs.id === ownNodeId) continue;
        const expanded = expandRect(obs, 6);
        if (dir.x !== 0) {
            if (port.y > expanded.y && port.y < expanded.y + expanded.height) {
                if (dir.x > 0 && expanded.x >= port.x - 1) {
                    maxLen = Math.min(maxLen, Math.max(8, expanded.x - port.x - 2));
                } else if (dir.x < 0 && expanded.x + expanded.width <= port.x + 1) {
                    maxLen = Math.min(
                        maxLen,
                        Math.max(8, port.x - (expanded.x + expanded.width) - 2)
                    );
                }
            }
        } else if (port.x > expanded.x && port.x < expanded.x + expanded.width) {
            if (dir.y > 0 && expanded.y >= port.y - 1) {
                maxLen = Math.min(maxLen, Math.max(8, expanded.y - port.y - 2));
            } else if (dir.y < 0 && expanded.y + expanded.height <= port.y + 1) {
                maxLen = Math.min(
                    maxLen,
                    Math.max(8, port.y - (expanded.y + expanded.height) - 2)
                );
            }
        }
    }

    return {
        x: port.x + dir.x * maxLen,
        y: port.y + dir.y * maxLen,
    };
}

function appendOrthogonalHop(
    out: Point[],
    from: Point,
    to: Point,
    preferHorizontalFirst: boolean
): void {
    if (pointsClose(from, to, 0.5)) return;
    if (Math.abs(from.x - to.x) <= 0.5 || Math.abs(from.y - to.y) <= 0.5) {
        out.push({ x: to.x, y: to.y });
        return;
    }

    const elbow = preferHorizontalFirst
        ? { x: to.x, y: from.y }
        : { x: from.x, y: to.y };
    out.push(elbow, { x: to.x, y: to.y });
}

/**
 * Constrói uma polilinha estritamente ortogonal passando por todos os waypoints definidos manualmente,
 * preservando a saída/entrada limpa pelas portas mesmo quando os blocos são movidos.
 */
export function buildManualOrthogonalPolyline(
    source: Point,
    sourceSide: WireSide,
    target: Point,
    targetSide: WireSide,
    waypoints: Point[],
    ownSourceId: string,
    ownTargetId: string,
    obstacles: ObstacleRect[]
): Point[] {
    const cleanWaypoints = waypoints.filter(
        (wp) =>
            Number.isFinite(wp.x) &&
            Number.isFinite(wp.y) &&
            !pointsClose(wp, source, 4) &&
            !pointsClose(wp, target, 4)
    );

    const sourceStub = computeSafePortStub(source, sourceSide, ownSourceId, obstacles);
    const targetStub = computeSafePortStub(target, targetSide, ownTargetId, obstacles);

    if (cleanWaypoints.length === 0) {
        const fallback = [source, sourceStub];
        const firstHoriz = sourceSide === "left" || sourceSide === "right";
        appendOrthogonalHop(fallback, sourceStub, targetStub, firstHoriz);
        fallback.push(target);
        return simplifyOrthogonalPoints(fallback);
    }

    const points: Point[] = [{ x: source.x, y: source.y }];
    const sVec = getSideVector(sourceSide);
    const firstWp = cleanWaypoints[0];

    const firstIsAlignedAhead =
        (sVec.x !== 0 &&
            Math.abs(firstWp.y - source.y) <= 0.5 &&
            (firstWp.x - source.x) * sVec.x >= 8) ||
        (sVec.y !== 0 &&
            Math.abs(firstWp.x - source.x) <= 0.5 &&
            (firstWp.y - source.y) * sVec.y >= 8);

    if (!firstIsAlignedAhead) {
        points.push(sourceStub);
    }

    for (let i = 0; i < cleanWaypoints.length; i++) {
        const curr = cleanWaypoints[i];
        const prev = points[points.length - 1];
        let preferHorizFirst: boolean;

        if (i === 0) {
            if (sVec.x !== 0) {
                preferHorizFirst = (curr.x - prev.x) * sVec.x > 0;
            } else {
                preferHorizFirst = (curr.y - prev.y) * sVec.y <= 0;
            }
        } else if (points.length >= 2) {
            const pBefore = points[points.length - 2];
            const prevWasHorizontal = Math.abs(prev.y - pBefore.y) <= 0.5;
            preferHorizFirst = !prevWasHorizontal;
        } else {
            preferHorizFirst = Math.abs(curr.x - prev.x) >= Math.abs(curr.y - prev.y);
        }

        appendOrthogonalHop(points, prev, curr, preferHorizFirst);
    }

    const tVec = getSideVector(targetSide);
    const last = points[points.length - 1];
    const lastIsAlignedAhead =
        (tVec.x !== 0 &&
            Math.abs(last.y - target.y) <= 0.5 &&
            (last.x - target.x) * tVec.x >= 8) ||
        (tVec.y !== 0 &&
            Math.abs(last.x - target.x) <= 0.5 &&
            (last.y - target.y) * tVec.y >= 8);

    if (!lastIsAlignedAhead) {
        const prevBeforeLast =
            points.length >= 2 ? points[points.length - 2] : sourceStub;
        const prevHoriz = Math.abs(last.y - prevBeforeLast.y) <= 0.5;
        let preferHoriz: boolean;
        if (tVec.x !== 0 && (last.x - targetStub.x) * tVec.x < 0) {
            preferHoriz = false;
        } else if (tVec.y !== 0 && (last.y - targetStub.y) * tVec.y < 0) {
            preferHoriz = true;
        } else {
            preferHoriz = !prevHoriz;
        }
        appendOrthogonalHop(points, last, targetStub, preferHoriz);
    }

    points.push({ x: target.x, y: target.y });
    return simplifyOrthogonalPoints(points);
}

interface CoordCandidate {
    value: number;
    priority: number;
}

function buildAxisCoordinates(
    candidates: CoordCandidate[],
    mustKeep: number[],
    maxCount: number = FULL_MAX_GRID_LINES
): number[] {
    const sorted = [...candidates].sort((a, b) => a.priority - b.priority || a.value - b.value);
    const picked: CoordCandidate[] = [];

    for (const v of mustKeep) {
        if (!picked.some((p) => Math.abs(p.value - v) < 0.5)) {
            picked.push({ value: v, priority: 0 });
        }
    }

    for (const item of sorted) {
        if (picked.some((p) => Math.abs(p.value - item.value) < 3)) {
            continue;
        }
        picked.push(item);
        if (picked.length >= maxCount) break;
    }

    return picked.map((p) => p.value).sort((a, b) => a - b);
}

class MinHeap<T> {
    private items: Array<{ score: number; value: T }> = [];

    get size(): number {
        return this.items.length;
    }

    push(score: number, value: T): void {
        const items = this.items;
        items.push({ score, value });
        let idx = items.length - 1;
        while (idx > 0) {
            const parent = (idx - 1) >> 1;
            if (items[parent].score <= items[idx].score) break;
            const tmp = items[parent];
            items[parent] = items[idx];
            items[idx] = tmp;
            idx = parent;
        }
    }

    pop(): T | undefined {
        const items = this.items;
        if (items.length === 0) return undefined;
        const top = items[0].value;
        const last = items.pop()!;
        if (items.length > 0) {
            items[0] = last;
            let idx = 0;
            const len = items.length;
            while (true) {
                const left = idx * 2 + 1;
                const right = left + 1;
                let smallest = idx;
                if (left < len && items[left].score < items[smallest].score) {
                    smallest = left;
                }
                if (right < len && items[right].score < items[smallest].score) {
                    smallest = right;
                }
                if (smallest === idx) break;
                const tmp = items[idx];
                items[idx] = items[smallest];
                items[smallest] = tmp;
                idx = smallest;
            }
        }
        return top;
    }
}

function buildFallbackDetour(
    sourceStub: Point,
    targetStub: Point,
    sourceSide: WireSide,
    targetSide: WireSide,
    obstacles: ObstacleRect[]
): Point[] {
    const midX = snapToWireGrid((sourceStub.x + targetStub.x) / 2);
    const midY = snapToWireGrid((sourceStub.y + targetStub.y) / 2);

    const candidates: Point[][] = [
        [sourceStub, { x: midX, y: sourceStub.y }, { x: midX, y: targetStub.y }, targetStub],
        [sourceStub, { x: sourceStub.x, y: midY }, { x: targetStub.x, y: midY }, targetStub],
    ];

    let minY = Math.min(sourceStub.y, targetStub.y) - OBSTACLE_MARGIN * 2;
    let maxY = Math.max(sourceStub.y, targetStub.y) + OBSTACLE_MARGIN * 2;
    let minX = Math.min(sourceStub.x, targetStub.x) - OBSTACLE_MARGIN * 2;
    let maxX = Math.max(sourceStub.x, targetStub.x) + OBSTACLE_MARGIN * 2;

    for (const obs of obstacles) {
        minY = Math.min(minY, obs.y - OBSTACLE_MARGIN);
        maxY = Math.max(maxY, obs.y + obs.height + OBSTACLE_MARGIN);
        minX = Math.min(minX, obs.x - OBSTACLE_MARGIN);
        maxX = Math.max(maxX, obs.x + obs.width + OBSTACLE_MARGIN);
    }

    candidates.push(
        [sourceStub, { x: sourceStub.x, y: minY }, { x: targetStub.x, y: minY }, targetStub],
        [sourceStub, { x: sourceStub.x, y: maxY }, { x: targetStub.x, y: maxY }, targetStub],
        [sourceStub, { x: minX, y: sourceStub.y }, { x: minX, y: targetStub.y }, targetStub],
        [sourceStub, { x: maxX, y: sourceStub.y }, { x: maxX, y: targetStub.y }, targetStub],
        [
            sourceStub,
            { x: minX, y: sourceStub.y },
            { x: minX, y: minY },
            { x: targetStub.x, y: minY },
            targetStub,
        ],
        [
            sourceStub,
            { x: minX, y: sourceStub.y },
            { x: minX, y: maxY },
            { x: targetStub.x, y: maxY },
            targetStub,
        ],
        [
            sourceStub,
            { x: maxX, y: sourceStub.y },
            { x: maxX, y: minY },
            { x: targetStub.x, y: minY },
            targetStub,
        ],
        [
            sourceStub,
            { x: maxX, y: sourceStub.y },
            { x: maxX, y: maxY },
            { x: targetStub.x, y: maxY },
            targetStub,
        ]
    );

    const preferHoriz = sourceSide === "left" || sourceSide === "right";
    let bestPath = candidates[preferHoriz ? 0 : 1];
    let bestScore = Number.POSITIVE_INFINITY;

    for (const path of candidates) {
        let score = 0;
        for (let i = 0; i < path.length - 1; i++) {
            const p1 = path[i];
            const p2 = path[i + 1];
            score += Math.abs(p2.x - p1.x) + Math.abs(p2.y - p1.y);
            for (const obs of obstacles) {
                if (segmentIntersectsRectInterior(p1, p2, obs, 1)) {
                    score += OBSTACLE_FALLBACK_PENALTY;
                }
            }
        }
        if (targetSide === "left" && path[path.length - 2].x > targetStub.x) {
            score += 200;
        }
        if (score < bestScore) {
            bestScore = score;
            bestPath = path;
        }
    }

    return bestPath;
}

function segmentHitsFlatRect(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    rx1: number,
    rx2: number,
    ry1: number,
    ry2: number
): boolean {
    if (rx1 >= rx2 || ry1 >= ry2) return false;
    const minX = x1 <= x2 ? x1 : x2;
    const maxX = x1 >= x2 ? x1 : x2;
    const minY = y1 <= y2 ? y1 : y2;
    const maxY = y1 >= y2 ? y1 : y2;

    if (Math.abs(y1 - y2) <= 0.5) {
        const y = (y1 + y2) * 0.5;
        return y > ry1 && y < ry2 && maxX > rx1 && minX < rx2;
    }
    if (Math.abs(x1 - x2) <= 0.5) {
        const x = (x1 + x2) * 0.5;
        return x > rx1 && x < rx2 && maxY > ry1 && minY < ry2;
    }
    return maxX > rx1 && minX < rx2 && maxY > ry1 && minY < ry2;
}

function buildFlatObstacles(obstacles: ObstacleRect[]): FlatObstacle[] {
    const out: FlatObstacle[] = new Array(obstacles.length);
    for (let i = 0; i < obstacles.length; i++) {
        const o = obstacles[i];
        out[i] = {
            id: o.id,
            rx1: o.x + 1,
            rx2: o.x + o.width - 1,
            ry1: o.y + 1,
            ry2: o.y + o.height - 1,
            sx1: o.x - 9,
            sx2: o.x + o.width + 9,
            sy1: o.y - 9,
            sy2: o.y + o.height + 9,
        };
    }
    return out;
}

function buildFlatOccupied(
    occupied: InternalSegmentRef[],
    sourceKey: string,
    targetKey: string,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number
): { occH: FlatHorizSeg[]; occV: FlatVertSeg[] } {
    const occH: FlatHorizSeg[] = [];
    const occV: FlatVertSeg[] = [];
    for (let i = 0; i < occupied.length; i++) {
        const seg = occupied[i];
        const sMinX = seg.x1 <= seg.x2 ? seg.x1 : seg.x2;
        const sMaxX = seg.x1 >= seg.x2 ? seg.x1 : seg.x2;
        const sMinY = seg.y1 <= seg.y2 ? seg.y1 : seg.y2;
        const sMaxY = seg.y1 >= seg.y2 ? seg.y1 : seg.y2;
        if (sMaxX < minX || sMinX > maxX || sMaxY < minY || sMinY > maxY) {
            continue;
        }
        const sharedPort = seg.sourceKey === sourceKey || seg.targetKey === targetKey;
        if (seg.isHorizontal) {
            occH.push({ y: seg.y1, minX: sMinX, maxX: sMaxX, sharedPort });
        } else {
            occV.push({ x: seg.x1, minY: sMinY, maxY: sMaxY, sharedPort });
        }
    }
    return { occH, occV };
}

function evaluateFastCandidate(
    poly: Point[],
    input: WireRouteInput,
    sourceStub: Point,
    targetStub: Point,
    flatObstacles: FlatObstacle[],
    occH: FlatHorizSeg[],
    occV: FlatVertSeg[],
    maxAllowedCrossings: number
): boolean {
    let crossings = 0;
    for (let i = 0; i < poly.length - 1; i++) {
        const p1 = poly[i];
        const p2 = poly[i + 1];
        const x1 = p1.x;
        const y1 = p1.y;
        const x2 = p2.x;
        const y2 = p2.y;
        if (Math.abs(x1 - x2) <= 0.5 && Math.abs(y1 - y2) <= 0.5) continue;

        const isHoriz = Math.abs(y1 - y2) <= 0.5;
        const isFirstSeg = i === 0;
        const isLastSeg = i === poly.length - 2;
        const touchesSourceStub =
            i === 1 || (Math.abs(x1 - sourceStub.x) <= 1 && Math.abs(y1 - sourceStub.y) <= 1);
        const touchesTargetStub =
            i === poly.length - 3 ||
            (Math.abs(x2 - targetStub.x) <= 1 && Math.abs(y2 - targetStub.y) <= 1);

        for (let k = 0; k < flatObstacles.length; k++) {
            const obs = flatObstacles[k];
            if (isFirstSeg && obs.id === input.sourceNodeId) continue;
            if (isLastSeg && obs.id === input.targetNodeId) continue;
            if (segmentHitsFlatRect(x1, y1, x2, y2, obs.rx1, obs.rx2, obs.ry1, obs.ry2)) {
                return false;
            }
            const ignoreOwnSoft =
                (touchesSourceStub && obs.id === input.sourceNodeId) ||
                (touchesTargetStub && obs.id === input.targetNodeId);
            if (
                !ignoreOwnSoft &&
                segmentHitsFlatRect(x1, y1, x2, y2, obs.sx1, obs.sx2, obs.sy1, obs.sy2)
            ) {
                return false;
            }
        }

        const minX = x1 <= x2 ? x1 : x2;
        const maxX = x1 >= x2 ? x1 : x2;
        const minY = y1 <= y2 ? y1 : y2;
        const maxY = y1 >= y2 ? y1 : y2;

        if (isHoriz) {
            for (let k = 0; k < occH.length; k++) {
                const seg = occH[k];
                if (seg.sharedPort) continue;
                if (Math.abs(y1 - seg.y) < 10) {
                    const overlap =
                        (maxX < seg.maxX ? maxX : seg.maxX) -
                        (minX > seg.minX ? minX : seg.minX);
                    if (overlap > 1) return false;
                }
            }
            for (let k = 0; k < occV.length; k++) {
                const seg = occV[k];
                if (seg.sharedPort) continue;
                if (
                    seg.x > minX + 1 &&
                    seg.x < maxX - 1 &&
                    y1 > seg.minY + 1 &&
                    y1 < seg.maxY - 1
                ) {
                    crossings++;
                    if (crossings > maxAllowedCrossings) return false;
                }
            }
        } else {
            for (let k = 0; k < occV.length; k++) {
                const seg = occV[k];
                if (seg.sharedPort) continue;
                if (Math.abs(x1 - seg.x) < 10) {
                    const overlap =
                        (maxY < seg.maxY ? maxY : seg.maxY) -
                        (minY > seg.minY ? minY : seg.minY);
                    if (overlap > 1) return false;
                }
            }
            for (let k = 0; k < occH.length; k++) {
                const seg = occH[k];
                if (seg.sharedPort) continue;
                if (
                    x1 > seg.minX + 1 &&
                    x1 < seg.maxX - 1 &&
                    seg.y > minY + 1 &&
                    seg.y < maxY - 1
                ) {
                    crossings++;
                    if (crossings > maxAllowedCrossings) return false;
                }
            }
        }
    }
    return true;
}

/**
 * Testa caminhos ortogonais diretos (linha reta, Z e contorno em U por pistas paralelas)
 * antes de alocar grade A*. Reduz drasticamente a latência na maioria dos fios.
 */
function tryFastDirectRoute(
    input: WireRouteInput,
    sourceStub: Point,
    targetStub: Point,
    relevantObstacles: ObstacleRect[],
    flatObstacles: FlatObstacle[],
    occH: FlatHorizSeg[],
    occV: FlatVertSeg[],
    mode: "full" | "fast"
): Point[] | null {
    const maxAllowedCrossings = mode === "full" ? 0 : 1;
    const isHorizontalExit =
        input.sourceSide === "left" || input.sourceSide === "right";
    const candidates: Point[][] = [];

    // 1. Direto se alinhado
    if (
        Math.abs(sourceStub.x - targetStub.x) <= 0.5 ||
        Math.abs(sourceStub.y - targetStub.y) <= 0.5
    ) {
        candidates.push([input.source, sourceStub, targetStub, input.target]);
    }

    // 2. Z-paths (H-V-H e V-H-V) em faixas de LANE_SPACING
    const midX = snapToWireGrid((sourceStub.x + targetStub.x) * 0.5);
    const midY = snapToWireGrid((sourceStub.y + targetStub.y) * 0.5);
    const laneOffsets = [0, 1, -1, 2, -2, 3, -3, 4, -4];

    const hvhXs: number[] = [];
    for (const k of laneOffsets) hvhXs.push(midX + k * LANE_SPACING);
    hvhXs.push(sourceStub.x + LANE_SPACING, targetStub.x - LANE_SPACING);

    const vhvYs: number[] = [];
    for (const k of laneOffsets) vhvYs.push(midY + k * LANE_SPACING);
    vhvYs.push(sourceStub.y + LANE_SPACING, targetStub.y - LANE_SPACING);

    if (isHorizontalExit) {
        for (const x of hvhXs) {
            candidates.push([
                input.source,
                sourceStub,
                { x, y: sourceStub.y },
                { x, y: targetStub.y },
                targetStub,
                input.target,
            ]);
        }
        for (const y of vhvYs) {
            candidates.push([
                input.source,
                sourceStub,
                { x: sourceStub.x, y },
                { x: targetStub.x, y },
                targetStub,
                input.target,
            ]);
        }
    } else {
        for (const y of vhvYs) {
            candidates.push([
                input.source,
                sourceStub,
                { x: sourceStub.x, y },
                { x: targetStub.x, y },
                targetStub,
                input.target,
            ]);
        }
        for (const x of hvhXs) {
            candidates.push([
                input.source,
                sourceStub,
                { x, y: sourceStub.y },
                { x, y: targetStub.y },
                targetStub,
                input.target,
            ]);
        }
    }

    // 3. Contorno simples em U acima/abaixo de blocos bloqueando a caixa direta
    const dMinX = Math.min(sourceStub.x, targetStub.x) - 16;
    const dMaxX = Math.max(sourceStub.x, targetStub.x) + 16;
    const dMinY = Math.min(sourceStub.y, targetStub.y) - 16;
    const dMaxY = Math.max(sourceStub.y, targetStub.y) + 16;

    let hasInnerBlocker = false;
    let minObsTop = Number.POSITIVE_INFINITY;
    let maxObsBottom = Number.NEGATIVE_INFINITY;

    for (const obs of relevantObstacles) {
        if (obs.id === input.sourceNodeId || obs.id === input.targetNodeId) continue;
        if (
            obs.x + obs.width >= dMinX &&
            obs.x <= dMaxX &&
            obs.y + obs.height >= dMinY &&
            obs.y <= dMaxY
        ) {
            hasInnerBlocker = true;
            if (obs.y < minObsTop) minObsTop = obs.y;
            if (obs.y + obs.height > maxObsBottom) maxObsBottom = obs.y + obs.height;
        }
    }

    if (hasInnerBlocker) {
        for (let k = 0; k < 4; k++) {
            const topY = minObsTop - OBSTACLE_MARGIN - k * LANE_SPACING;
            const botY = maxObsBottom + OBSTACLE_MARGIN + k * LANE_SPACING;
            const xOff = k * LANE_SPACING;
            const sx =
                input.sourceSide === "right"
                    ? sourceStub.x + xOff
                    : input.sourceSide === "left"
                      ? sourceStub.x - xOff
                      : sourceStub.x;
            const tx =
                input.targetSide === "left"
                    ? targetStub.x - xOff
                    : input.targetSide === "right"
                      ? targetStub.x + xOff
                      : targetStub.x;

            candidates.push([
                input.source,
                sourceStub,
                { x: sx, y: sourceStub.y },
                { x: sx, y: topY },
                { x: tx, y: topY },
                { x: tx, y: targetStub.y },
                targetStub,
                input.target,
            ]);
            candidates.push([
                input.source,
                sourceStub,
                { x: sx, y: sourceStub.y },
                { x: sx, y: botY },
                { x: tx, y: botY },
                { x: tx, y: targetStub.y },
                targetStub,
                input.target,
            ]);
        }
    }

    for (let i = 0; i < candidates.length; i++) {
        const simplified = simplifyOrthogonalPoints(candidates[i]);
        if (
            evaluateFastCandidate(
                simplified,
                input,
                sourceStub,
                targetStub,
                flatObstacles,
                occH,
                occV,
                maxAllowedCrossings
            )
        ) {
            return simplified;
        }
    }

    return null;
}

/**
 * Executa roteamento automático A* em grafo de visibilidade ortogonal com desvio de obstáculos,
 * penalização forte de sobreposição entre portas distintas e redução de cruzamentos.
 */
function routeAutoOrthogonalAStar(
    input: WireRouteInput,
    sourceStub: Point,
    targetStub: Point,
    obstacles: ObstacleRect[],
    occupied: InternalSegmentRef[],
    mode: "full" | "fast"
): Point[] {
    const sourceKey = getSourceKey(input);
    const targetKey = getTargetKey(input);

    const searchBox = {
        minX: Math.min(sourceStub.x, targetStub.x) - 240,
        maxX: Math.max(sourceStub.x, targetStub.x) + 240,
        minY: Math.min(sourceStub.y, targetStub.y) - 240,
        maxY: Math.max(sourceStub.y, targetStub.y) + 240,
    };

    const relevantObstacles = obstacles.filter(
        (obs) =>
            obs.x + obs.width >= searchBox.minX - 120 &&
            obs.x <= searchBox.maxX + 120 &&
            obs.y + obs.height >= searchBox.minY - 120 &&
            obs.y <= searchBox.maxY + 120
    );

    const allFlatObstacles = buildFlatObstacles(obstacles);
    const { occH, occV } = buildFlatOccupied(
        occupied,
        sourceKey,
        targetKey,
        searchBox.minX,
        searchBox.maxX,
        searchBox.minY,
        searchBox.maxY
    );

    const fastHit = tryFastDirectRoute(
        input,
        sourceStub,
        targetStub,
        obstacles,
        allFlatObstacles,
        occH,
        occV,
        mode
    );
    if (fastHit) {
        return fastHit;
    }

    const xCandidates: CoordCandidate[] = [
        { value: sourceStub.x, priority: 0 },
        { value: targetStub.x, priority: 0 },
        { value: snapToWireGrid((sourceStub.x + targetStub.x) / 2), priority: 2 },
        { value: sourceStub.x + LANE_SPACING, priority: 3 },
        { value: sourceStub.x - LANE_SPACING, priority: 3 },
        { value: targetStub.x + LANE_SPACING, priority: 3 },
        { value: targetStub.x - LANE_SPACING, priority: 3 },
    ];
    const yCandidates: CoordCandidate[] = [
        { value: sourceStub.y, priority: 0 },
        { value: targetStub.y, priority: 0 },
        { value: snapToWireGrid((sourceStub.y + targetStub.y) / 2), priority: 2 },
        { value: sourceStub.y + LANE_SPACING, priority: 3 },
        { value: sourceStub.y - LANE_SPACING, priority: 3 },
        { value: targetStub.y + LANE_SPACING, priority: 3 },
        { value: targetStub.y - LANE_SPACING, priority: 3 },
    ];

    const corridorMinX = Math.min(sourceStub.x, targetStub.x) - 48;
    const corridorMaxX = Math.max(sourceStub.x, targetStub.x) + 48;
    const corridorMinY = Math.min(sourceStub.y, targetStub.y) - 48;
    const corridorMaxY = Math.max(sourceStub.y, targetStub.y) + 48;

    for (const obs of relevantObstacles) {
        const left = obs.x - OBSTACLE_MARGIN;
        const right = obs.x + obs.width + OBSTACLE_MARGIN;
        const top = obs.y - OBSTACLE_MARGIN;
        const bottom = obs.y + obs.height + OBSTACLE_MARGIN;
        const inCorridor =
            obs.x + obs.width >= corridorMinX &&
            obs.x <= corridorMaxX &&
            obs.y + obs.height >= corridorMinY &&
            obs.y <= corridorMaxY;
        const edgePriority = inCorridor ? 1 : 2;
        const lanePriority = inCorridor ? 2 : 3;

        xCandidates.push(
            { value: left, priority: edgePriority },
            { value: right, priority: edgePriority },
            { value: left - LANE_SPACING, priority: lanePriority },
            { value: right + LANE_SPACING, priority: lanePriority }
        );
        yCandidates.push(
            { value: top, priority: edgePriority },
            { value: bottom, priority: edgePriority },
            { value: top - LANE_SPACING, priority: lanePriority },
            { value: bottom + LANE_SPACING, priority: lanePriority }
        );
    }

    const minEdge = Math.min(relevantObstacles.length, 6);
    if (minEdge >= 2) {
        const obsXEdges: number[] = [];
        const obsYEdges: number[] = [];
        for (let i = 0; i < relevantObstacles.length; i++) {
            const o = relevantObstacles[i];
            obsXEdges.push(o.x, o.x + o.width);
            obsYEdges.push(o.y, o.y + o.height);
        }
        obsXEdges.sort((a, b) => a - b);
        for (let i = 0; i < obsXEdges.length - 1; i++) {
            const gap = obsXEdges[i + 1] - obsXEdges[i];
            if (gap >= 16 && gap <= 200) {
                xCandidates.push({
                    value: snapToWireGrid((obsXEdges[i] + obsXEdges[i + 1]) / 2),
                    priority: 3,
                });
            }
        }
        obsYEdges.sort((a, b) => a - b);
        for (let i = 0; i < obsYEdges.length - 1; i++) {
            const gap = obsYEdges[i + 1] - obsYEdges[i];
            if (gap >= 16 && gap <= 200) {
                yCandidates.push({
                    value: snapToWireGrid((obsYEdges[i] + obsYEdges[i + 1]) / 2),
                    priority: 3,
                });
            }
        }
    }

    for (const seg of occH) {
        yCandidates.push(
            { value: seg.y - LANE_SPACING, priority: 2 },
            { value: seg.y + LANE_SPACING, priority: 2 }
        );
    }
    for (const seg of occV) {
        xCandidates.push(
            { value: seg.x - LANE_SPACING, priority: 2 },
            { value: seg.x + LANE_SPACING, priority: 2 }
        );
    }

    const maxGridLines = mode === "fast" ? FAST_MAX_GRID_LINES : FULL_MAX_GRID_LINES;
    const maxExpansions =
        mode === "fast" ? FAST_MAX_ASTAR_EXPANSIONS : FULL_MAX_ASTAR_EXPANSIONS;

    const mustKeepX = [sourceStub.x, targetStub.x];
    const mustKeepY = [sourceStub.y, targetStub.y];
    if (obstacles.length > 0) {
        let globalMinX = Number.POSITIVE_INFINITY;
        let globalMaxX = Number.NEGATIVE_INFINITY;
        let globalMinY = Number.POSITIVE_INFINITY;
        let globalMaxY = Number.NEGATIVE_INFINITY;
        for (const obs of obstacles) {
            if (obs.x < globalMinX) globalMinX = obs.x;
            if (obs.x + obs.width > globalMaxX) globalMaxX = obs.x + obs.width;
            if (obs.y < globalMinY) globalMinY = obs.y;
            if (obs.y + obs.height > globalMaxY) globalMaxY = obs.y + obs.height;
        }
        mustKeepX.push(globalMinX - OBSTACLE_MARGIN, globalMaxX + OBSTACLE_MARGIN);
        mustKeepY.push(globalMinY - OBSTACLE_MARGIN, globalMaxY + OBSTACLE_MARGIN);
    }

    const xs = buildAxisCoordinates(xCandidates, mustKeepX, maxGridLines);
    const ys = buildAxisCoordinates(yCandidates, mustKeepY, maxGridLines);

    const startIx = xs.findIndex((v) => Math.abs(v - sourceStub.x) < 0.5);
    const startIy = ys.findIndex((v) => Math.abs(v - sourceStub.y) < 0.5);
    const goalIx = xs.findIndex((v) => Math.abs(v - targetStub.x) < 0.5);
    const goalIy = ys.findIndex((v) => Math.abs(v - targetStub.y) < 0.5);

    if (startIx < 0 || startIy < 0 || goalIx < 0 || goalIy < 0) {
        return simplifyOrthogonalPoints([
            input.source,
            ...buildFallbackDetour(
                sourceStub,
                targetStub,
                input.sourceSide,
                input.targetSide,
                obstacles
            ),
            input.target,
        ]);
    }

    const gridMinX = xs[0] - OBSTACLE_MARGIN;
    const gridMaxX = xs[xs.length - 1] + OBSTACLE_MARGIN;
    const gridMinY = ys[0] - OBSTACLE_MARGIN;
    const gridMaxY = ys[ys.length - 1] + OBSTACLE_MARGIN;
    const astarFlatObstacles = buildFlatObstacles(
        obstacles.filter(
            (obs) =>
                obs.x + obs.width >= gridMinX &&
                obs.x <= gridMaxX &&
                obs.y + obs.height >= gridMinY &&
                obs.y <= gridMaxY
        )
    );

    const nx = xs.length;
    const ny = ys.length;
    const totalStates = nx * ny * 3;
    const gScore =
        totalStates <= MAX_STATE_BUFFER
            ? sharedGScore.fill(Number.POSITIVE_INFINITY, 0, totalStates)
            : new Float64Array(totalStates).fill(Number.POSITIVE_INFINITY);
    const parent =
        totalStates <= MAX_STATE_BUFFER
            ? sharedParent.fill(-1, 0, totalStates)
            : new Int32Array(totalStates).fill(-1);
    const closed =
        totalStates <= MAX_STATE_BUFFER
            ? sharedClosed.fill(0, 0, totalStates)
            : new Uint8Array(totalStates);

    const encode = (ix: number, iy: number, dir: number) => (iy * nx + ix) * 3 + dir;
    const startDir =
        input.sourceSide === "left" || input.sourceSide === "right" ? 1 : 2;
    const startState = encode(startIx, startIy, 0);
    gScore[startState] = 0;

    const heap = new MinHeap<number>();
    const weightedHeuristic = (ix: number, iy: number) =>
        (Math.abs(xs[ix] - targetStub.x) + Math.abs(ys[iy] - targetStub.y)) *
        ASTAR_HEURISTIC_WEIGHT;
    heap.push(weightedHeuristic(startIx, startIy), startState);

    const computeEdgeCost = (
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        moveDir: 1 | 2,
        prevDir: number
    ): number => {
        const segLen = Math.abs(x2 - x1) + Math.abs(y2 - y1);
        let cost = segLen;

        if (prevDir === 0) {
            if (moveDir !== startDir) {
                cost += BEND_PENALTY;
            }
        } else if (prevDir !== moveDir) {
            cost += BEND_PENALTY;
        }

        const touchesSourceStub =
            (Math.abs(x1 - sourceStub.x) <= 1 && Math.abs(y1 - sourceStub.y) <= 1) ||
            (Math.abs(x2 - sourceStub.x) <= 1 && Math.abs(y2 - sourceStub.y) <= 1);
        const touchesTargetStub =
            (Math.abs(x1 - targetStub.x) <= 1 && Math.abs(y1 - targetStub.y) <= 1) ||
            (Math.abs(x2 - targetStub.x) <= 1 && Math.abs(y2 - targetStub.y) <= 1);

        for (let i = 0; i < astarFlatObstacles.length; i++) {
            const obs = astarFlatObstacles[i];
            if (segmentHitsFlatRect(x1, y1, x2, y2, obs.rx1, obs.rx2, obs.ry1, obs.ry2)) {
                cost += OBSTACLE_FALLBACK_PENALTY;
                continue;
            }
            const ignoreOwnStubClearance =
                (touchesSourceStub && obs.id === input.sourceNodeId) ||
                (touchesTargetStub && obs.id === input.targetNodeId);
            if (
                !ignoreOwnStubClearance &&
                segmentHitsFlatRect(x1, y1, x2, y2, obs.sx1, obs.sx2, obs.sy1, obs.sy2)
            ) {
                cost += CLEARANCE_PENALTY;
            }
        }

        const minX = x1 <= x2 ? x1 : x2;
        const maxX = x1 >= x2 ? x1 : x2;
        const minY = y1 <= y2 ? y1 : y2;
        const maxY = y1 >= y2 ? y1 : y2;

        if (moveDir === 1) {
            for (let i = 0; i < occH.length; i++) {
                const seg = occH[i];
                const dy = Math.abs(y1 - seg.y);
                if (dy < 10) {
                    const overlap =
                        (maxX < seg.maxX ? maxX : seg.maxX) -
                        (minX > seg.minX ? minX : seg.minX);
                    if (overlap > 1) {
                        if (seg.sharedPort) {
                            cost += overlap * 0.15;
                        } else if (dy <= 2) {
                            cost += OVERLAP_PENALTY + OVERLAP_PER_PX * overlap;
                        } else {
                            cost += OVERLAP_PENALTY * 0.35 + OVERLAP_PER_PX * 0.5 * overlap;
                        }
                    }
                }
            }
            for (let i = 0; i < occV.length; i++) {
                const seg = occV[i];
                if (
                    !seg.sharedPort &&
                    seg.x > minX + 1 &&
                    seg.x < maxX - 1 &&
                    y1 > seg.minY + 1 &&
                    y1 < seg.maxY - 1
                ) {
                    cost += CROSSING_PENALTY;
                }
            }
        } else {
            for (let i = 0; i < occV.length; i++) {
                const seg = occV[i];
                const dx = Math.abs(x1 - seg.x);
                if (dx < 10) {
                    const overlap =
                        (maxY < seg.maxY ? maxY : seg.maxY) -
                        (minY > seg.minY ? minY : seg.minY);
                    if (overlap > 1) {
                        if (seg.sharedPort) {
                            cost += overlap * 0.15;
                        } else if (dx <= 2) {
                            cost += OVERLAP_PENALTY + OVERLAP_PER_PX * overlap;
                        } else {
                            cost += OVERLAP_PENALTY * 0.35 + OVERLAP_PER_PX * 0.5 * overlap;
                        }
                    }
                }
            }
            for (let i = 0; i < occH.length; i++) {
                const seg = occH[i];
                if (
                    !seg.sharedPort &&
                    x1 > seg.minX + 1 &&
                    x1 < seg.maxX - 1 &&
                    seg.y > minY + 1 &&
                    seg.y < maxY - 1
                ) {
                    cost += CROSSING_PENALTY;
                }
            }
        }

        return cost;
    };

    let goalState = -1;
    let expansions = 0;

    while (heap.size > 0 && expansions < maxExpansions) {
        const state = heap.pop()!;
        if (closed[state]) continue;
        closed[state] = 1;
        expansions++;

        const dir = state % 3;
        const cell = (state - dir) / 3;
        const ix = cell % nx;
        const iy = (cell - ix) / nx;

        if (ix === goalIx && iy === goalIy) {
            goalState = state;
            break;
        }

        const baseG = gScore[state];
        const x1 = xs[ix];
        const y1 = ys[iy];

        if (ix > 0) {
            const nextIx = ix - 1;
            const nState = encode(nextIx, iy, 1);
            if (!closed[nState]) {
                const tentative = baseG + computeEdgeCost(x1, y1, xs[nextIx], y1, 1, dir);
                if (tentative < gScore[nState]) {
                    gScore[nState] = tentative;
                    parent[nState] = state;
                    heap.push(tentative + weightedHeuristic(nextIx, iy), nState);
                }
            }
        }
        if (ix + 1 < nx) {
            const nextIx = ix + 1;
            const nState = encode(nextIx, iy, 1);
            if (!closed[nState]) {
                const tentative = baseG + computeEdgeCost(x1, y1, xs[nextIx], y1, 1, dir);
                if (tentative < gScore[nState]) {
                    gScore[nState] = tentative;
                    parent[nState] = state;
                    heap.push(tentative + weightedHeuristic(nextIx, iy), nState);
                }
            }
        }
        if (iy > 0) {
            const nextIy = iy - 1;
            const nState = encode(ix, nextIy, 2);
            if (!closed[nState]) {
                const tentative = baseG + computeEdgeCost(x1, y1, x1, ys[nextIy], 2, dir);
                if (tentative < gScore[nState]) {
                    gScore[nState] = tentative;
                    parent[nState] = state;
                    heap.push(tentative + weightedHeuristic(ix, nextIy), nState);
                }
            }
        }
        if (iy + 1 < ny) {
            const nextIy = iy + 1;
            const nState = encode(ix, nextIy, 2);
            if (!closed[nState]) {
                const tentative = baseG + computeEdgeCost(x1, y1, x1, ys[nextIy], 2, dir);
                if (tentative < gScore[nState]) {
                    gScore[nState] = tentative;
                    parent[nState] = state;
                    heap.push(tentative + weightedHeuristic(ix, nextIy), nState);
                }
            }
        }
    }

    if (goalState === -1) {
        return simplifyOrthogonalPoints([
            input.source,
            ...buildFallbackDetour(
                sourceStub,
                targetStub,
                input.sourceSide,
                input.targetSide,
                obstacles
            ),
            input.target,
        ]);
    }

    const reversed: Point[] = [];
    let cur = goalState;
    while (cur !== -1) {
        const dir = cur % 3;
        const cell = (cur - dir) / 3;
        const ix = cell % nx;
        const iy = (cell - ix) / nx;
        reversed.push({ x: xs[ix], y: ys[iy] });
        cur = parent[cur];
    }
    reversed.reverse();

    return simplifyOrthogonalPoints([input.source, ...reversed, input.target]);
}

function collectInternalSegments(state: RoutedWireState): InternalSegmentRef[] {
    const refs: InternalSegmentRef[] = [];
    for (let i = 0; i < state.points.length - 1; i++) {
        const p1 = state.points[i];
        const p2 = state.points[i + 1];
        const isHorizontal = Math.abs(p1.y - p2.y) <= 0.5;
        refs.push({
            edgeId: state.input.id,
            sourceKey: state.sourceKey,
            targetKey: state.targetKey,
            isManual: state.isManual,
            segIndex: i,
            x1: p1.x,
            y1: p1.y,
            x2: p2.x,
            y2: p2.y,
            isHorizontal,
        });
    }
    return refs;
}

function segmentCanShiftTo(
    state: RoutedWireState,
    segIdx: number,
    newCoord: number,
    isHorizontal: boolean,
    obstacles: ObstacleRect[]
): boolean {
    const pts = state.points;
    if (segIdx <= 0 || segIdx >= pts.length - 2) return false;

    const p1 = pts[segIdx];
    const p2 = pts[segIdx + 1];
    const prev = pts[segIdx - 1];
    const next = pts[segIdx + 2];

    const shifted1 = isHorizontal
        ? { x: p1.x, y: newCoord }
        : { x: newCoord, y: p1.y };
    const shifted2 = isHorizontal
        ? { x: p2.x, y: newCoord }
        : { x: newCoord, y: p2.y };

    const checks: Array<[Point, Point]> = [
        [prev, shifted1],
        [shifted1, shifted2],
        [shifted2, next],
    ];

    for (const [a, b] of checks) {
        for (const obs of obstacles) {
            if (
                (obs.id === state.input.sourceNodeId && pointsClose(a, state.input.source, 2)) ||
                (obs.id === state.input.targetNodeId && pointsClose(b, state.input.target, 2))
            ) {
                continue;
            }
            if (segmentIntersectsRectInterior(a, b, obs, 1)) {
                return false;
            }
        }
    }
    return true;
}

/**
 * Separa segmentos internos paralelos de fios automáticos pertencentes a portas distintas
 * que estejam colineares ou mais próximos que `10px`, distribuindo-os em trilhas espaçadas.
 */
function separateParallelWireSegments(
    states: RoutedWireState[],
    obstacles: ObstacleRect[]
): void {
    const stateMap = new Map(states.map((s) => [s.input.id, s]));

    const separateOrientation = (horizontal: boolean) => {
        const candidates: Array<{
            state: RoutedWireState;
            segIdx: number;
            coord: number;
            spanMin: number;
            spanMax: number;
        }> = [];

        for (const state of states) {
            if (state.isManual || state.reused) continue;
            for (let i = 1; i < state.points.length - 2; i++) {
                const p1 = state.points[i];
                const p2 = state.points[i + 1];
                const isH = Math.abs(p1.y - p2.y) <= 0.5;
                if (isH !== horizontal) continue;
                const coord = horizontal ? p1.y : p1.x;
                const spanMin = horizontal ? Math.min(p1.x, p2.x) : Math.min(p1.y, p2.y);
                const spanMax = horizontal ? Math.max(p1.x, p2.x) : Math.max(p1.y, p2.y);
                if (spanMax - spanMin < 4) continue;
                candidates.push({ state, segIdx: i, coord, spanMin, spanMax });
            }
        }

        const visited = new Set<number>();
        for (let i = 0; i < candidates.length; i++) {
            if (visited.has(i)) continue;
            const cluster = [candidates[i]];
            visited.add(i);

            let changed = true;
            while (changed) {
                changed = false;
                for (let j = 0; j < candidates.length; j++) {
                    if (visited.has(j)) continue;
                    const cand = candidates[j];
                    const matches = cluster.some(
                        (member) =>
                            member.state.sourceKey !== cand.state.sourceKey &&
                            member.state.targetKey !== cand.state.targetKey &&
                            Math.abs(member.coord - cand.coord) < 10 &&
                            Math.min(member.spanMax, cand.spanMax) -
                                Math.max(member.spanMin, cand.spanMin) >
                                2
                    );
                    if (matches) {
                        visited.add(j);
                        cluster.push(cand);
                        changed = true;
                    }
                }
            }

            if (cluster.length <= 1) continue;

            const baseCoord =
                cluster.reduce((sum, item) => sum + item.coord, 0) / cluster.length;
            cluster.sort((a, b) =>
                a.coord !== b.coord
                    ? a.coord - b.coord
                    : a.state.input.id.localeCompare(b.state.input.id)
            );

            const half = (cluster.length - 1) / 2;
            const plannedShifts: Array<{
                state: RoutedWireState;
                segIdx: number;
                targetCoord: number;
            }> = [];

            for (let k = 0; k < cluster.length; k++) {
                const item = cluster[k];
                const targetCoord = Math.round(baseCoord + (k - half) * LANE_SPACING);
                if (
                    Math.abs(targetCoord - item.coord) >= 2 &&
                    segmentCanShiftTo(
                        item.state,
                        item.segIdx,
                        targetCoord,
                        horizontal,
                        obstacles
                    )
                ) {
                    plannedShifts.push({
                        state: stateMap.get(item.state.input.id)!,
                        segIdx: item.segIdx,
                        targetCoord,
                    });
                }
            }

            for (const shift of plannedShifts) {
                const pts = shift.state.points;
                if (shift.segIdx < 1 || shift.segIdx >= pts.length - 2) continue;
                if (horizontal) {
                    pts[shift.segIdx] = { x: pts[shift.segIdx].x, y: shift.targetCoord };
                    pts[shift.segIdx + 1] = {
                        x: pts[shift.segIdx + 1].x,
                        y: shift.targetCoord,
                    };
                } else {
                    pts[shift.segIdx] = { x: shift.targetCoord, y: pts[shift.segIdx].y };
                    pts[shift.segIdx + 1] = {
                        x: shift.targetCoord,
                        y: pts[shift.segIdx + 1].y,
                    };
                }
            }
        }
    };

    separateOrientation(true);
    separateOrientation(false);

    for (const state of states) {
        if (!state.isManual && !state.reused) {
            state.points = simplifyOrthogonalPoints(state.points);
        }
    }
}

function axisRange(a: number, b: number): AxisBounds {
    return a <= b ? { min: a, max: b } : { min: b, max: a };
}

/**
 * Detecta pontos de cruzamento perpendicular (marcados no fio horizontal para renderizar arco de ponte)
 * e pontos de junção onde fios de uma mesma porta se bifurcam.
 */
function detectCrossingsAndJunctions(states: RoutedWireState[]): {
    crossingsByEdge: Map<string, WireCrossing[]>;
    junctionsByEdge: Map<string, Point[]>;
} {
    const crossingsByEdge = new Map<string, WireCrossing[]>();
    const junctionsByEdge = new Map<string, Point[]>();
    const bboxes: Array<{ minX: number; maxX: number; minY: number; maxY: number }> =
        new Array(states.length);

    for (let i = 0; i < states.length; i++) {
        const state = states[i];
        crossingsByEdge.set(state.input.id, []);
        junctionsByEdge.set(state.input.id, []);

        let minX = Number.POSITIVE_INFINITY;
        let maxX = Number.NEGATIVE_INFINITY;
        let minY = Number.POSITIVE_INFINITY;
        let maxY = Number.NEGATIVE_INFINITY;
        for (const pt of state.points) {
            if (pt.x < minX) minX = pt.x;
            if (pt.x > maxX) maxX = pt.x;
            if (pt.y < minY) minY = pt.y;
            if (pt.y > maxY) maxY = pt.y;
        }
        bboxes[i] = { minX, maxX, minY, maxY };
    }

    for (let i = 0; i < states.length; i++) {
        const boxA = bboxes[i];
        for (let j = i + 1; j < states.length; j++) {
            const boxB = bboxes[j];
            const a = states[i];
            const b = states[j];
            const sameSource = a.sourceKey === b.sourceKey;
            const sameTarget = a.targetKey === b.targetKey;

            if (
                !sameSource &&
                !sameTarget &&
                (boxA.maxX < boxB.minX ||
                    boxB.maxX < boxA.minX ||
                    boxA.maxY < boxB.minY ||
                    boxB.maxY < boxA.minY)
            ) {
                continue;
            }

            if (sameSource || sameTarget) {
                // Detecta bifurcação compartilhada a partir da porta em comum
                const ptsA = sameSource ? a.points : [...a.points].reverse();
                const ptsB = sameSource ? b.points : [...b.points].reverse();

                let lastShared: Point | null = null;
                for (let sa = 0; sa < ptsA.length - 1; sa++) {
                    const a1 = ptsA[sa];
                    const a2 = ptsA[sa + 1];
                    const aHoriz = Math.abs(a1.y - a2.y) <= 0.5;

                    for (let sb = 0; sb < ptsB.length - 1; sb++) {
                        const b1 = ptsB[sb];
                        const b2 = ptsB[sb + 1];
                        const bHoriz = Math.abs(b1.y - b2.y) <= 0.5;
                        if (aHoriz !== bHoriz) continue;

                        if (aHoriz && Math.abs(a1.y - b1.y) <= 1) {
                            const rA = axisRange(a1.x, a2.x);
                            const rB = axisRange(b1.x, b2.x);
                            const overlapEnd = Math.min(rA.max, rB.max);
                            const overlapStart = Math.max(rA.min, rB.min);
                            if (overlapEnd - overlapStart > 2) {
                                const endX = a2.x >= a1.x ? overlapEnd : overlapStart;
                                lastShared = { x: endX, y: a1.y };
                            }
                        } else if (!aHoriz && Math.abs(a1.x - b1.x) <= 1) {
                            const rA = axisRange(a1.y, a2.y);
                            const rB = axisRange(b1.y, b2.y);
                            const overlapEnd = Math.min(rA.max, rB.max);
                            const overlapStart = Math.max(rA.min, rB.min);
                            if (overlapEnd - overlapStart > 2) {
                                const endY = a2.y >= a1.y ? overlapEnd : overlapStart;
                                lastShared = { x: a1.x, y: endY };
                            }
                        }
                    }
                }

                const originAnchor = sameSource ? a.input.source : a.input.target;
                if (lastShared && !pointsClose(lastShared, originAnchor, 4)) {
                    const addJunction = (edgeId: string, pt: Point) => {
                        const list = junctionsByEdge.get(edgeId)!;
                        if (!list.some((existing) => pointsClose(existing, pt, 2))) {
                            list.push(pt);
                        }
                    };
                    addJunction(a.input.id, lastShared);
                    addJunction(b.input.id, lastShared);
                }
                continue;
            }

            // Detecta cruzamento perpendicular entre segmentos de A e B
            for (let sa = 0; sa < a.points.length - 1; sa++) {
                const a1 = a.points[sa];
                const a2 = a.points[sa + 1];
                const aHoriz = Math.abs(a1.y - a2.y) <= 0.5;

                for (let sb = 0; sb < b.points.length - 1; sb++) {
                    const b1 = b.points[sb];
                    const b2 = b.points[sb + 1];
                    const bHoriz = Math.abs(b1.y - b2.y) <= 0.5;
                    if (aHoriz === bHoriz) continue;

                    const horizEdgeId = aHoriz ? a.input.id : b.input.id;
                    const horizSegIdx = aHoriz ? sa : sb;
                    const h1 = aHoriz ? a1 : b1;
                    const h2 = aHoriz ? a2 : b2;
                    const v1 = aHoriz ? b1 : a1;
                    const v2 = aHoriz ? b2 : a2;

                    const hMinX = Math.min(h1.x, h2.x);
                    const hMaxX = Math.max(h1.x, h2.x);
                    const hY = (h1.y + h2.y) / 2;
                    const vX = (v1.x + v2.x) / 2;
                    const vMinY = Math.min(v1.y, v2.y);
                    const vMaxY = Math.max(v1.y, v2.y);

                    if (
                        vX > hMinX + 8 &&
                        vX < hMaxX - 8 &&
                        hY > vMinY + 8 &&
                        hY < vMaxY - 8
                    ) {
                        const targetList = crossingsByEdge.get(horizEdgeId)!;
                        if (!targetList.some((c) => Math.abs(c.x - vX) < 3 && Math.abs(c.y - hY) < 3)) {
                            targetList.push({
                                x: vX,
                                y: hY,
                                segmentIndex: horizSegIdx,
                            });
                        }
                    }
                }
            }
        }
    }

    return { crossingsByEdge, junctionsByEdge };
}

/**
 * Gera o path SVG ortogonal com cantos suavemente arredondados (`Q`) e arcos de salto (`A`)
 * nos cruzamentos horizontais.
 */
export function buildOrthogonalSvgPath(
    points: Point[],
    crossings: WireCrossing[] = []
): string {
    if (points.length === 0) return "";
    if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;

    const parts: string[] = [`M ${points[0].x} ${points[0].y}`];

    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        const dx = p2.x - p1.x;
        const dy = p2.y - p1.y;
        const segLen = Math.hypot(dx, dy);

        if (segLen < 0.01) continue;

        let startTrim = 0;
        if (i > 0) {
            const prev = points[i - 1];
            const prevLen = Math.hypot(p1.x - prev.x, p1.y - prev.y);
            const r = Math.min(CORNER_RADIUS, prevLen / 2 - 1, segLen / 2 - 1);
            if (r >= 1) startTrim = r;
        }

        let endTrim = 0;
        if (i < points.length - 2) {
            const next = points[i + 2];
            const nextLen = Math.hypot(next.x - p2.x, next.y - p2.y);
            const r = Math.min(CORNER_RADIUS, segLen / 2 - 1, nextLen / 2 - 1);
            if (r >= 1) endTrim = r;
        }

        const ux = dx / segLen;
        const uy = dy / segLen;

        const drawEndX = p2.x - ux * endTrim;
        const drawEndY = p2.y - uy * endTrim;

        // Renderiza saltos semicirculares apenas em segmentos horizontais
        if (Math.abs(dy) <= 0.5 && crossings.length > 0) {
            const dirSign = dx >= 0 ? 1 : -1;
            const segCrossings = crossings
                .filter((c) => c.segmentIndex === i)
                .sort((a, b) => (dx >= 0 ? a.x - b.x : b.x - a.x));

            let cursorX = p1.x + ux * startTrim;
            for (const c of segCrossings) {
                const distFromStart = (c.x - cursorX) * dirSign;
                const distFromEnd = (drawEndX - c.x) * dirSign;
                if (distFromStart <= HOP_RADIUS + 2 || distFromEnd <= HOP_RADIUS + 2) {
                    continue;
                }
                const entryX = c.x - dirSign * HOP_RADIUS;
                const exitX = c.x + dirSign * HOP_RADIUS;
                const sweep = dx > 0 ? 1 : 0;
                parts.push(`L ${entryX} ${p1.y}`);
                parts.push(
                    `A ${HOP_RADIUS} ${HOP_RADIUS} 0 0 ${sweep} ${exitX} ${p1.y}`
                );
                cursorX = exitX;
            }
        }

        parts.push(`L ${drawEndX} ${drawEndY}`);

        if (endTrim >= 1 && i < points.length - 2) {
            const next = points[i + 2];
            const nextLen = Math.hypot(next.x - p2.x, next.y - p2.y);
            const nx = (next.x - p2.x) / nextLen;
            const ny = (next.y - p2.y) / nextLen;
            const cornerExitX = p2.x + nx * endTrim;
            const cornerExitY = p2.y + ny * endTrim;
            parts.push(`Q ${p2.x} ${p2.y} ${cornerExitX} ${cornerExitY}`);
        }
    }

    return parts.join(" ");
}

function buildWireSegments(points: Point[]): WireSegment[] {
    const segments: WireSegment[] = [];
    for (let i = 0; i < points.length - 1; i++) {
        const p1 = points[i];
        const p2 = points[i + 1];
        const dx = Math.abs(p2.x - p1.x);
        const dy = Math.abs(p2.y - p1.y);
        const orientation = dx >= dy ? "horizontal" : "vertical";
        segments.push({
            index: i,
            p1,
            p2,
            orientation,
            length: Math.hypot(dx, dy),
            midPoint: {
                x: (p1.x + p2.x) / 2,
                y: (p1.y + p2.y) / 2,
            },
            draggable: points.length >= 4 && i >= 1 && i <= points.length - 3,
        });
    }
    return segments;
}

function computeLabelPosition(points: Point[], segments: WireSegment[]): Point {
    if (segments.length === 0) {
        return points[0] ?? { x: 0, y: 0 };
    }
    const candidates =
        segments.length >= 3 ? segments.slice(1, segments.length - 1) : segments;
    let best = candidates[0];
    for (const seg of candidates) {
        if (seg.length > best.length) {
            best = seg;
        }
    }
    return best.midPoint;
}

/**
 * Calcula coordenadamente todas as rotas de fios do canvas:
 * 1. Fios manuais são fixados primeiro para que os automáticos desviem deles;
 * 2. Fios automáticos são ordenados deterministicamente e roteados com A*;
 * 3. Segmentos paralelos próximos são separados em trilhas (`LANE_SPACING`);
 * 4. Cruzamentos, junções e paths SVG finais são gerados para renderização.
 */
function canReusePreviousAutoRoute(
    input: WireRouteInput,
    prev: WireRouteResult | undefined,
    dirtyNodeIds: ReadonlySet<string> | undefined,
    dirtyEdgeIds: ReadonlySet<string> | undefined,
    dirtyNodeBoxes: Array<{ rx1: number; rx2: number; ry1: number; ry2: number }>
): boolean {
    if (!prev || prev.isManual || prev.points.length < 2) return false;
    if (dirtyEdgeIds?.has(input.id)) return false;
    if (dirtyNodeIds?.has(input.sourceNodeId) || dirtyNodeIds?.has(input.targetNodeId)) {
        return false;
    }
    const pts = prev.points;
    if (
        !pointsClose(pts[0], input.source, 0.5) ||
        !pointsClose(pts[pts.length - 1], input.target, 0.5)
    ) {
        return false;
    }
    if (dirtyNodeBoxes.length > 0) {
        for (let i = 0; i < pts.length - 1; i++) {
            const p1 = pts[i];
            const p2 = pts[i + 1];
            for (let k = 0; k < dirtyNodeBoxes.length; k++) {
                const box = dirtyNodeBoxes[k];
                if (
                    segmentHitsFlatRect(
                        p1.x,
                        p1.y,
                        p2.x,
                        p2.y,
                        box.rx1,
                        box.rx2,
                        box.ry1,
                        box.ry2
                    )
                ) {
                    return false;
                }
            }
        }
    }
    return true;
}

export function computeAllWireRoutes(
    inputs: WireRouteInput[],
    obstacles: ObstacleRect[],
    options?: ComputeWireRoutesOptions
): Map<string, WireRouteResult> {
    const mode = options?.mode ?? "full";
    const previousRoutes = options?.previousRoutes;
    const dirtyNodeIds = options?.dirtyNodeIds;
    const dirtyEdgeIds = options?.dirtyEdgeIds;

    const dirtyNodeBoxes: Array<{ rx1: number; rx2: number; ry1: number; ry2: number }> = [];
    if (mode === "fast" && dirtyNodeIds && dirtyNodeIds.size > 0) {
        for (const obs of obstacles) {
            if (dirtyNodeIds.has(obs.id)) {
                dirtyNodeBoxes.push({
                    rx1: obs.x - 8,
                    rx2: obs.x + obs.width + 8,
                    ry1: obs.y - 8,
                    ry2: obs.y + obs.height + 8,
                });
            }
        }
    }

    const manualInputs: WireRouteInput[] = [];
    const reusedAutoInputs: Array<{ input: WireRouteInput; prev: WireRouteResult }> = [];
    const autoInputs: WireRouteInput[] = [];

    for (const input of inputs) {
        if (input.waypoints && input.waypoints.length > 0) {
            manualInputs.push(input);
        } else if (
            mode === "fast" &&
            previousRoutes &&
            canReusePreviousAutoRoute(
                input,
                previousRoutes.get(input.id),
                dirtyNodeIds,
                dirtyEdgeIds,
                dirtyNodeBoxes
            )
        ) {
            reusedAutoInputs.push({ input, prev: previousRoutes.get(input.id)! });
        } else {
            autoInputs.push(input);
        }
    }

    autoInputs.sort((a, b) => {
        const distA = Math.abs(a.target.x - a.source.x) + Math.abs(a.target.y - a.source.y);
        const distB = Math.abs(b.target.x - b.source.x) + Math.abs(b.target.y - b.source.y);
        if (distA !== distB) return distA - distB;
        if (a.source.y !== b.source.y) return a.source.y - b.source.y;
        return a.id.localeCompare(b.id);
    });

    const states: RoutedWireState[] = [];
    const occupied: InternalSegmentRef[] = [];

    for (const input of manualInputs) {
        const sourceStub = computeSafePortStub(
            input.source,
            input.sourceSide,
            input.sourceNodeId,
            obstacles
        );
        const targetStub = computeSafePortStub(
            input.target,
            input.targetSide,
            input.targetNodeId,
            obstacles
        );
        const points = buildManualOrthogonalPolyline(
            input.source,
            input.sourceSide,
            input.target,
            input.targetSide,
            input.waypoints ?? [],
            input.sourceNodeId,
            input.targetNodeId,
            obstacles
        );
        const state: RoutedWireState = {
            input,
            sourceKey: getSourceKey(input),
            targetKey: getTargetKey(input),
            sourceStub,
            targetStub,
            points,
            isManual: true,
        };
        states.push(state);
        occupied.push(...collectInternalSegments(state));
    }

    for (const { input, prev } of reusedAutoInputs) {
        const sourceStub = prev.points[1] ?? prev.points[0];
        const targetStub = prev.points[prev.points.length - 2] ?? prev.points[prev.points.length - 1];
        const state: RoutedWireState = {
            input,
            sourceKey: getSourceKey(input),
            targetKey: getTargetKey(input),
            sourceStub,
            targetStub,
            points: prev.points,
            isManual: false,
            reused: true,
        };
        states.push(state);
        occupied.push(...collectInternalSegments(state));
    }

    for (const input of autoInputs) {
        const sourceStub = computeSafePortStub(
            input.source,
            input.sourceSide,
            input.sourceNodeId,
            obstacles
        );
        const targetStub = computeSafePortStub(
            input.target,
            input.targetSide,
            input.targetNodeId,
            obstacles
        );
        const points = routeAutoOrthogonalAStar(
            input,
            sourceStub,
            targetStub,
            obstacles,
            occupied,
            mode
        );
        const state: RoutedWireState = {
            input,
            sourceKey: getSourceKey(input),
            targetKey: getTargetKey(input),
            sourceStub,
            targetStub,
            points,
            isManual: false,
        };
        states.push(state);
        occupied.push(...collectInternalSegments(state));
    }

    separateParallelWireSegments(states, obstacles);

    const { crossingsByEdge, junctionsByEdge } = detectCrossingsAndJunctions(states);
    const results = new Map<string, WireRouteResult>();

    for (const state of states) {
        const crossings = crossingsByEdge.get(state.input.id) ?? [];
        const junctions = junctionsByEdge.get(state.input.id) ?? [];
        const segments = buildWireSegments(state.points);
        const svgPath = buildOrthogonalSvgPath(state.points, crossings);
        const labelPosition = computeLabelPosition(state.points, segments);

        results.set(state.input.id, {
            edgeId: state.input.id,
            points: state.points,
            segments,
            crossings,
            junctions,
            svgPath,
            labelPosition,
            isManual: state.isManual,
        });
    }

    return results;
}

/**
 * Extrai os vértices intermediários editáveis (removendo apenas as pontas das portas).
 */
export function extractEditableWaypointsFromPolyline(points: Point[]): Point[] {
    const clean = simplifyOrthogonalPoints(points);
    if (clean.length <= 2) return [];
    const source = clean[0];
    const target = clean[clean.length - 1];
    return clean
        .slice(1, clean.length - 1)
        .filter((p) => !pointsClose(p, source, 4) && !pointsClose(p, target, 4))
        .map((p) => ({ x: p.x, y: p.y }));
}

/**
 * Desliza um segmento ortogonal perpendicularmente (com snap à grade), preservando stub seguro
 * caso o segmento toque o início ou o fim da polilinha.
 */
export function dragOrthogonalSegment(
    points: Point[],
    segmentIndex: number,
    targetCoord: number,
    sourceSide: WireSide,
    targetSide: WireSide
): Point[] {
    const clean = simplifyOrthogonalPoints(points);
    if (segmentIndex < 0 || segmentIndex >= clean.length - 1) {
        return extractEditableWaypointsFromPolyline(clean);
    }

    const snapped = snapToWireGrid(targetCoord);
    const p1 = clean[segmentIndex];
    const p2 = clean[segmentIndex + 1];
    const isHorizontal = Math.abs(p1.y - p2.y) <= 0.5;
    const isFirst = segmentIndex === 0;
    const isLast = segmentIndex === clean.length - 2;

    const updated: Point[] = clean.map((p) => ({ x: p.x, y: p.y }));

    if (isFirst || isLast) {
        const stubDist = 16;
        const nextPoints: Point[] = [];
        for (let i = 0; i < clean.length; i++) {
            nextPoints.push({ x: clean[i].x, y: clean[i].y });
            if (i === segmentIndex) {
                const startAnchor = isFirst
                    ? {
                          x:
                              p1.x +
                              getSideVector(sourceSide).x *
                                  Math.min(stubDist, Math.abs(p2.x - p1.x) * 0.4 || stubDist),
                          y:
                              p1.y +
                              getSideVector(sourceSide).y *
                                  Math.min(stubDist, Math.abs(p2.y - p1.y) * 0.4 || stubDist),
                      }
                    : { ...p1 };

                const endAnchor = isLast
                    ? {
                          x:
                              p2.x +
                              getSideVector(targetSide).x *
                                  Math.min(stubDist, Math.abs(p2.x - p1.x) * 0.4 || stubDist),
                          y:
                              p2.y +
                              getSideVector(targetSide).y *
                                  Math.min(stubDist, Math.abs(p2.y - p1.y) * 0.4 || stubDist),
                      }
                    : { ...p2 };

                if (isHorizontal) {
                    nextPoints.push(
                        { x: startAnchor.x, y: p1.y },
                        { x: startAnchor.x, y: snapped },
                        { x: endAnchor.x, y: snapped },
                        { x: endAnchor.x, y: p2.y }
                    );
                } else {
                    nextPoints.push(
                        { x: p1.x, y: startAnchor.y },
                        { x: snapped, y: startAnchor.y },
                        { x: snapped, y: endAnchor.y },
                        { x: p2.x, y: endAnchor.y }
                    );
                }
            }
        }
        return extractEditableWaypointsFromPolyline(nextPoints);
    }

    if (isHorizontal) {
        updated[segmentIndex] = { x: p1.x, y: snapped };
        updated[segmentIndex + 1] = { x: p2.x, y: snapped };
    } else {
        updated[segmentIndex] = { x: snapped, y: p1.y };
        updated[segmentIndex + 1] = { x: snapped, y: p2.y };
    }

    return extractEditableWaypointsFromPolyline(updated);
}

/**
 * Insere uma nova quebra (waypoint) projetada sobre o segmento selecionado com snap à grade.
 */
export function insertBreakpointOnSegment(
    points: Point[],
    segmentIndex: number,
    clickPos: Point
): { waypoints: Point[]; insertedIndex: number } {
    const clean = simplifyOrthogonalPoints(points);
    if (segmentIndex < 0 || segmentIndex >= clean.length - 1) {
        const wps = extractEditableWaypointsFromPolyline(clean);
        return { waypoints: wps, insertedIndex: Math.max(0, wps.length - 1) };
    }

    const p1 = clean[segmentIndex];
    const p2 = clean[segmentIndex + 1];
    const isHorizontal = Math.abs(p1.y - p2.y) <= 0.5;

    let projected: Point;
    if (isHorizontal) {
        const minX = Math.min(p1.x, p2.x);
        const maxX = Math.max(p1.x, p2.x);
        const clampedX = Math.max(minX + 8, Math.min(maxX - 8, clickPos.x));
        projected = {
            x: snapToWireGrid(maxX - minX >= 16 ? clampedX : (minX + maxX) / 2),
            y: p1.y,
        };
    } else {
        const minY = Math.min(p1.y, p2.y);
        const maxY = Math.max(p1.y, p2.y);
        const clampedY = Math.max(minY + 8, Math.min(maxY - 8, clickPos.y));
        projected = {
            x: p1.x,
            y: snapToWireGrid(maxY - minY >= 16 ? clampedY : (minY + maxY) / 2),
        };
    }

    const rawWaypoints = [
        ...clean.slice(1, segmentIndex + 1),
        projected,
        ...clean.slice(segmentIndex + 1, clean.length - 1),
    ];

    const deduped: Point[] = [];
    for (const wp of rawWaypoints) {
        if (!deduped.some((existing) => pointsClose(existing, wp, 2))) {
            deduped.push({ x: wp.x, y: wp.y });
        }
    }

    const insertedIndex = deduped.findIndex((wp) => pointsClose(wp, projected, 2));
    return {
        waypoints: deduped,
        insertedIndex: insertedIndex >= 0 ? insertedIndex : Math.max(0, deduped.length - 1),
    };
}

/**
 * Divide um segmento em dois cotovelos ortogonais criando um degrau em "U" (jog)
 * deslocado para `offsetCoord` com snap à grade.
 */
export function splitSegmentWithJog(
    points: Point[],
    segmentIndex: number,
    offsetCoord: number
): Point[] {
    const clean = simplifyOrthogonalPoints(points);
    if (segmentIndex < 0 || segmentIndex >= clean.length - 1) {
        return extractEditableWaypointsFromPolyline(clean);
    }

    const p1 = clean[segmentIndex];
    const p2 = clean[segmentIndex + 1];
    const isHorizontal = Math.abs(p1.y - p2.y) <= 0.5;
    const snappedOffset = snapToWireGrid(offsetCoord);

    const jogPoints: Point[] = [];
    if (isHorizontal) {
        const minX = Math.min(p1.x, p2.x);
        const maxX = Math.max(p1.x, p2.x);
        const span = maxX - minX;
        const c1 = span >= 32 ? snapToWireGrid(minX + span * 0.35) : snapToWireGrid(minX + span * 0.25);
        const c2 = span >= 32 ? snapToWireGrid(minX + span * 0.65) : snapToWireGrid(minX + span * 0.75);
        const ordered = p2.x >= p1.x ? [c1, c2] : [c2, c1];
        jogPoints.push(
            { x: ordered[0], y: p1.y },
            { x: ordered[0], y: snappedOffset },
            { x: ordered[1], y: snappedOffset },
            { x: ordered[1], y: p2.y }
        );
    } else {
        const minY = Math.min(p1.y, p2.y);
        const maxY = Math.max(p1.y, p2.y);
        const span = maxY - minY;
        const c1 = span >= 32 ? snapToWireGrid(minY + span * 0.35) : snapToWireGrid(minY + span * 0.25);
        const c2 = span >= 32 ? snapToWireGrid(minY + span * 0.65) : snapToWireGrid(minY + span * 0.75);
        const ordered = p2.y >= p1.y ? [c1, c2] : [c2, c1];
        jogPoints.push(
            { x: p1.x, y: ordered[0] },
            { x: snappedOffset, y: ordered[0] },
            { x: snappedOffset, y: ordered[1] },
            { x: p2.x, y: ordered[1] }
        );
    }

    const combined = [
        ...clean.slice(0, segmentIndex + 1),
        ...jogPoints,
        ...clean.slice(segmentIndex + 1),
    ];

    return extractEditableWaypointsFromPolyline(combined);
}

/**
 * Atualiza a posição de uma quebra (waypoint) específica com snap à grade.
 */
export function moveWaypoint(
    waypoints: Point[],
    waypointIndex: number,
    newPos: Point
): Point[] {
    return waypoints.map((wp, idx) =>
        idx === waypointIndex
            ? { x: snapToWireGrid(newPos.x), y: snapToWireGrid(newPos.y) }
            : { x: wp.x, y: wp.y }
    );
}

/**
 * Remove uma quebra (waypoint) específica da lista manual do fio.
 */
export function removeWaypoint(waypoints: Point[], waypointIndex: number): Point[] {
    return waypoints.filter((_, idx) => idx !== waypointIndex);
}
