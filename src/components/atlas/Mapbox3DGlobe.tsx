// ============================================================================
// TRADYX ATLAS — PHOTOREALISTIC THREE.JS EARTH-AT-NIGHT 3D ORBITAL GLOBE
// (src/components/atlas/Mapbox3DGlobe.tsx)
// - Satellite surface graded for night (/textures/earth-surface-night.jpg) with real
//   relief (/textures/earth-topology.png); city lights are a separate emissive map
//   (/textures/earth-city-lights.jpg) so land and lights can be tuned independently
// - Natural Earth 1:50m land borders at r = 1.002
// - Limb glow: a thin haze that starts on the Earth's edge and fades out, never a
//   detached ring
// - City label hidden by default; shown ONLY on hub click / sidebar selection,
//   hidden again on Reset Vista or empty click
// ============================================================================

import React, { useEffect, useRef, useMemo, useState } from 'react';
import * as THREE from 'three';
import { Plus, Minus, RotateCcw, Globe } from 'lucide-react';
import { GlobalHub } from '../../types/atlas';
import { UNIQUE_COUNTRIES_COUNT } from '../../data/globalHubs';

interface Mapbox3DGlobeProps {
    hubs: GlobalHub[];
    onSelectHub: (hub: GlobalHub) => void;
    isHidden: boolean;
    focusedHub?: GlobalHub | null;
}

const EARTH_SURFACE_URL = '/textures/earth-surface-night.jpg';
const EARTH_LIGHTS_URL = '/textures/earth-city-lights.jpg';
const EARTH_TOPOLOGY_URL = '/textures/earth-topology.png';
const COUNTRIES_BORDERS_URL = '/textures/countries-borders-50m.geojson';

const DEG2RAD = Math.PI / 180;
const EARTH_RADIUS = 1.0;
const BORDERS_RADIUS = 1.002;
const HUBS_RADIUS = 1.004;
const LIMB_GLOW_RADIUS = 1.12;

const DEFAULT_LAT = 27;
const DEFAULT_LNG = 3;
const DEFAULT_CAMERA_Z = 3.45;
const MIN_CAMERA_Z = 1.55;
const MAX_CAMERA_Z = 5.4;

/**
 * Converts geographic (lat, lng) in degrees to exact Three.js SphereGeometry 3D coordinates.
 */
function latLngToVec3(lat: number, lng: number, radius: number): THREE.Vector3 {
    const phi = (lng + 180) * DEG2RAD;
    const theta = (90 - lat) * DEG2RAD;
    const sinTheta = Math.sin(theta);
    return new THREE.Vector3(
        -radius * Math.cos(phi) * sinTheta,
        radius * Math.cos(theta),
        radius * Math.sin(phi) * sinTheta
    );
}

/**
 * Computes target Euler rotation (rotX, rotY) on earthGroup to center (lat, lng) facing +Z camera.
 */
function latLngToGroupRotation(lat: number, lng: number): { x: number; y: number } {
    return {
        x: Math.max(-1.25, Math.min(1.25, lat * DEG2RAD)),
        y: -(lng + 90) * DEG2RAD
    };
}

/**
 * Creates a crisp radial glow sprite texture for the active/hovered hub marker.
 */
function createHubGlowTexture(): THREE.CanvasTexture | null {
    if (typeof document === 'undefined') return null;
    const size = 64;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255, 251, 235, 1)');
    grad.addColorStop(0.22, 'rgba(253, 230, 138, 0.92)');
    grad.addColorStop(0.45, 'rgba(245, 158, 11, 0.45)');
    grad.addColorStop(1, 'rgba(245, 158, 11, 0)');

    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
}

/**
 * Limb glow. For each fragment, `b` is the distance between the view ray and the Earth's
 * centre, so b = 1 is exactly the visible edge at any zoom. The glow peaks there, falls off
 * quickly on both sides and reaches zero before the shell ends, which avoids a second outline.
 */
function createLimbGlowMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
        uniforms: {
            uColor: { value: new THREE.Color('#a9c6dc') },
            uShellRadius: { value: LIMB_GLOW_RADIUS }
        },
        vertexShader: `
            varying vec3 vWorldPosition;
            void main() {
                vec4 worldPosition = modelMatrix * vec4(position, 1.0);
                vWorldPosition = worldPosition.xyz;
                gl_Position = projectionMatrix * viewMatrix * worldPosition;
            }
        `,
        fragmentShader: `
            uniform vec3 uColor;
            uniform float uShellRadius;
            varying vec3 vWorldPosition;
            void main() {
                vec3 rayDir = normalize(vWorldPosition - cameraPosition);
                float b = length(cross(cameraPosition, rayDir));
                float inside = 0.42 * exp((b - 1.0) / 0.007) + 0.22 * exp((b - 1.0) / 0.050);
                float outside = 0.42 * exp((1.0 - b) / 0.005) + 0.22 * exp((1.0 - b) / 0.024);
                float glow = b < 1.0 ? inside : outside;
                glow *= 1.0 - smoothstep(1.0, uShellRadius - 0.01, b);
                float topLight = 0.72 + 0.28 * normalize(vWorldPosition).y;
                gl_FragColor = vec4(uColor, glow * topLight);
            }
        `,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false
    });
}

function buildCountryBorderSegments(geojson: any): THREE.BufferGeometry {
    const positions: number[] = [];

    const pushLineCoords = (coords: number[][]) => {
        for (let i = 0; i < coords.length - 1; i += 1) {
            const c1 = coords[i];
            const c2 = coords[i + 1];
            if (!c1 || !c2 || c1.length < 2 || c2.length < 2) continue;
            // Skip antimeridian wrap jumps
            if (Math.abs(c1[0] - c2[0]) > 120) continue;
            const p1 = latLngToVec3(c1[1], c1[0], BORDERS_RADIUS);
            const p2 = latLngToVec3(c2[1], c2[0], BORDERS_RADIUS);
            positions.push(p1.x, p1.y, p1.z, p2.x, p2.y, p2.z);
        }
    };

    const features = Array.isArray(geojson?.features) ? geojson.features : [];
    for (const feat of features) {
        const geom = feat?.geometry;
        if (!geom) continue;
        if (geom.type === 'LineString' && Array.isArray(geom.coordinates)) {
            pushLineCoords(geom.coordinates);
        } else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
            for (const line of geom.coordinates) {
                if (Array.isArray(line)) pushLineCoords(line);
            }
        } else if (geom.type === 'Polygon' && Array.isArray(geom.coordinates)) {
            for (const ring of geom.coordinates) {
                if (Array.isArray(ring)) pushLineCoords(ring);
            }
        } else if (geom.type === 'MultiPolygon' && Array.isArray(geom.coordinates)) {
            for (const poly of geom.coordinates) {
                if (!Array.isArray(poly)) continue;
                for (const ring of poly) {
                    if (Array.isArray(ring)) pushLineCoords(ring);
                }
            }
        }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    return geometry;
}

export const Mapbox3DGlobe: React.FC<Mapbox3DGlobeProps> = React.memo(
    ({ hubs, onSelectHub, isHidden, focusedHub }) => {
        const mountRef = useRef<HTMLDivElement | null>(null);
        const activeLabelElRef = useRef<HTMLButtonElement | null>(null);

        const [isGlobeReady, setIsGlobeReady] = useState<boolean>(false);
        // Default: NO city labels visible on globe until user clicks a hub or selects from sidebar
        const [activeLabelHub, setActiveLabelHub] = useState<GlobalHub | null>(null);
        const [hoveredTooltip, setHoveredTooltip] = useState<{
            id: string;
            city: string;
            countryName: string;
            flag: string;
            symbol: string;
            x: number;
            y: number;
        } | null>(null);

        const onSelectHubRef = useRef(onSelectHub);
        onSelectHubRef.current = onSelectHub;

        const hubsRef = useRef<GlobalHub[]>(hubs);
        hubsRef.current = hubs;

        const activeLabelHubRef = useRef<GlobalHub | null>(activeLabelHub);
        activeLabelHubRef.current = activeLabelHub;

        const didInitFocusedRef = useRef<boolean>(false);
        const lastFocusedIdRef = useRef<string | null>(focusedHub?.id || null);

        // Interactive camera & globe rotation state held in refs for 60fps loop
        const initRot = latLngToGroupRotation(DEFAULT_LAT, DEFAULT_LNG);
        const stateRef = useRef({
            rotX: initRot.x,
            rotY: initRot.y,
            targetRotX: initRot.x,
            targetRotY: initRot.y,
            velX: 0,
            velY: 0,
            camZ: DEFAULT_CAMERA_Z,
            targetCamZ: DEFAULT_CAMERA_Z,
            isDragging: false,
            isFlying: false,
            lastPointerX: 0,
            lastPointerY: 0,
            downPointerX: 0,
            downPointerY: 0,
            hoveredHubId: null as string | null
        });

        // Precompute hub 3D positions whenever hubs list updates
        const hubPositionsRef = useRef<Array<{ hub: GlobalHub; pos: THREE.Vector3 }>>([]);
        useEffect(() => {
            hubPositionsRef.current = hubs.map((h) => ({
                hub: h,
                pos: latLngToVec3(h.lat, h.lng, HUBS_RADIUS)
            }));
        }, [hubs]);

        // Deterministic fine deep-space starfield on #06080D
        const spaceStars = useMemo(() => {
            return Array.from({ length: 90 }).map((_, i) => ({
                id: i,
                left: `${(i * 37.3 + 4.1) % 98.5}%`,
                top: `${(i * 61.7 + 5.3) % 97.2}%`,
                size: i % 10 === 0 ? 1.5 : 1,
                opacity: 0.14 + (i % 5) * 0.08
            }));
        }, []);

        const sceneApiRef = useRef<{
            rebuildHubMarkers: () => void;
            updateSelectedSprite: () => void;
            resizeNow: () => void;
        } | null>(null);

        // Initialize Three.js Photorealistic Earth-at-Night Scene
        useEffect(() => {
            const container = mountRef.current;
            if (!container) return;

            const width = Math.max(240, container.clientWidth);
            const height = Math.max(240, container.clientHeight);
            const aspect = width / height;

            const scene = new THREE.Scene();

            const camera = new THREE.PerspectiveCamera(38, aspect, 0.1, 100);
            const idealZ = Math.max(DEFAULT_CAMERA_Z, 3.25 / Math.min(1, aspect));
            stateRef.current.camZ = idealZ;
            stateRef.current.targetCamZ = idealZ;
            camera.position.set(0, 0, idealZ);

            const renderer = new THREE.WebGLRenderer({
                antialias: true,
                alpha: true,
                powerPreference: 'high-performance'
            });
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
            renderer.setSize(width, height);
            renderer.outputColorSpace = THREE.SRGBColorSpace;
            renderer.toneMapping = THREE.ACESFilmicToneMapping;
            renderer.toneMappingExposure = 1.04;
            renderer.domElement.style.display = 'block';
            renderer.domElement.style.width = '100%';
            renderer.domElement.style.height = '100%';
            renderer.domElement.style.cursor = 'grab';
            container.appendChild(renderer.domElement);

            // Soft, nearly frontal light: relief stays readable and no side of the globe goes black
            const ambientLight = new THREE.AmbientLight('#dfe6f0', 1.5);
            scene.add(ambientLight);

            const keyLight = new THREE.DirectionalLight('#ffffff', 1.5);
            keyLight.position.set(-1.6, 2.2, 3.8);
            scene.add(keyLight);

            // Main rotatable Earth group
            const earthGroup = new THREE.Group();
            earthGroup.rotation.order = 'XYZ';
            earthGroup.rotation.x = stateRef.current.rotX;
            earthGroup.rotation.y = stateRef.current.rotY;
            scene.add(earthGroup);

            // 1. Earth surface + relief + city lights
            const textureLoader = new THREE.TextureLoader();
            const maxAniso = renderer.capabilities.getMaxAnisotropy();

            const surfaceTex = textureLoader.load(EARTH_SURFACE_URL, () => {
                setIsGlobeReady(true);
            });
            surfaceTex.colorSpace = THREE.SRGBColorSpace;
            surfaceTex.anisotropy = maxAniso;

            const lightsTex = textureLoader.load(EARTH_LIGHTS_URL);
            lightsTex.colorSpace = THREE.SRGBColorSpace;
            lightsTex.anisotropy = maxAniso;

            const topoTex = textureLoader.load(EARTH_TOPOLOGY_URL);
            topoTex.anisotropy = Math.min(4, maxAniso);

            const earthGeo = new THREE.SphereGeometry(EARTH_RADIUS, 128, 128);
            const earthMat = new THREE.MeshPhongMaterial({
                map: surfaceTex,
                bumpMap: topoTex,
                bumpScale: 1.6,
                emissiveMap: lightsTex,
                emissive: new THREE.Color('#ffd79a'),
                emissiveIntensity: 2.4,
                specular: new THREE.Color('#0a1420'),
                shininess: 12
            });
            const earthMesh = new THREE.Mesh(earthGeo, earthMat);
            earthGroup.add(earthMesh);

            // 2. Limb glow
            const limbGeo = new THREE.SphereGeometry(LIMB_GLOW_RADIUS, 96, 96);
            const limbMat = createLimbGlowMaterial();
            const limbMesh = new THREE.Mesh(limbGeo, limbMat);
            limbMesh.renderOrder = 1;
            scene.add(limbMesh);

            // 3. National land borders
            let borderLines: THREE.LineSegments | null = null;
            const borderAbort = new AbortController();
            fetch(COUNTRIES_BORDERS_URL, { signal: borderAbort.signal })
                .then((r) => (r.ok ? r.json() : null))
                .then((geojson) => {
                    if (!geojson || borderAbort.signal.aborted) return;
                    const borderGeo = buildCountryBorderSegments(geojson);
                    const borderMat = new THREE.LineBasicMaterial({
                        color: 0xcbd5e1,
                        transparent: true,
                        opacity: 0.55,
                        depthWrite: false
                    });
                    borderLines = new THREE.LineSegments(borderGeo, borderMat);
                    borderLines.renderOrder = 2;
                    earthGroup.add(borderLines);
                })
                .catch(() => {
                    // ignore abort/fetch error cleanly
                });

            // 4. Crisp Small Pinpoint Hub Markers (InstancedMesh)
            const pinGeo = new THREE.SphereGeometry(1, 10, 10);
            const pinMat = new THREE.MeshBasicMaterial({
                color: 0xffffff,
                transparent: true,
                opacity: 0.88
            });
            let hubInstancedMesh: THREE.InstancedMesh | null = null;
            const dummyObj = new THREE.Object3D();
            const flagshipColor = new THREE.Color('#FDE68A');
            const standardColor = new THREE.Color('#E0A84A');

            const rebuildHubMarkers = () => {
                if (hubInstancedMesh) {
                    earthGroup.remove(hubInstancedMesh);
                    hubInstancedMesh.dispose();
                    hubInstancedMesh = null;
                }
                const list = hubsRef.current;
                if (list.length === 0) return;

                const mesh = new THREE.InstancedMesh(pinGeo, pinMat, list.length);
                list.forEach((h, i) => {
                    const pos = latLngToVec3(h.lat, h.lng, HUBS_RADIUS);
                    const scale = h.isFlagship ? 0.0062 : 0.0030;
                    dummyObj.position.copy(pos);
                    dummyObj.scale.setScalar(scale);
                    dummyObj.updateMatrix();
                    mesh.setMatrixAt(i, dummyObj.matrix);
                    mesh.setColorAt(i, h.isFlagship ? flagshipColor : standardColor);
                });
                mesh.instanceMatrix.needsUpdate = true;
                if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
                mesh.renderOrder = 3;
                hubInstancedMesh = mesh;
                earthGroup.add(mesh);
            };
            rebuildHubMarkers();

            // 5. Dedicated Warm Amber Glow Sprite for Active Selected Hub & Hover
            const glowTex = createHubGlowTexture();
            const selectedSpriteMat = new THREE.SpriteMaterial({
                map: glowTex || undefined,
                color: 0xfde68a,
                transparent: true,
                opacity: 0.95,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            const selectedSprite = new THREE.Sprite(selectedSpriteMat);
            selectedSprite.scale.set(0.085, 0.085, 1);
            selectedSprite.visible = false;
            selectedSprite.renderOrder = 4;
            earthGroup.add(selectedSprite);

            const hoverSpriteMat = new THREE.SpriteMaterial({
                map: glowTex || undefined,
                color: 0xfef08a,
                transparent: true,
                opacity: 0.85,
                blending: THREE.AdditiveBlending,
                depthWrite: false
            });
            const hoverSprite = new THREE.Sprite(hoverSpriteMat);
            hoverSprite.scale.set(0.068, 0.068, 1);
            hoverSprite.visible = false;
            hoverSprite.renderOrder = 4;
            earthGroup.add(hoverSprite);

            const updateSelectedSprite = () => {
                const active = activeLabelHubRef.current;
                if (active) {
                    const p = latLngToVec3(active.lat, active.lng, HUBS_RADIUS + 0.004);
                    selectedSprite.position.copy(p);
                    selectedSprite.visible = true;
                } else {
                    selectedSprite.visible = false;
                }
            };
            updateSelectedSprite();

            // Generous raycast hit-testing around small pinpoint markers for effortless clicking
            const raycaster = new THREE.Raycaster();
            const pointerNdc = new THREE.Vector2();
            const tmpWorld = new THREE.Vector3();
            const tmpNormal = new THREE.Vector3();
            const tmpCamDir = new THREE.Vector3();

            const findHubAtClientPoint = (clientX: number, clientY: number) => {
                const rect = renderer.domElement.getBoundingClientRect();
                const localX = clientX - rect.left;
                const localY = clientY - rect.top;
                pointerNdc.x = (localX / rect.width) * 2 - 1;
                pointerNdc.y = -(localY / rect.height) * 2 + 1;

                raycaster.setFromCamera(pointerNdc, camera);
                const hits = raycaster.intersectObject(earthMesh, false);
                if (hits.length === 0) return null;

                const localHit = earthGroup.worldToLocal(hits[0].point.clone()).normalize();
                // Expanded angular pick radius (~5 deg scaled with zoom) so small markers are easy to click
                const maxAngle = 0.088 * (stateRef.current.camZ / DEFAULT_CAMERA_Z);
                const minDot = Math.cos(maxAngle);

                let bestHub: GlobalHub | null = null;
                let bestDot = minDot;

                for (const item of hubPositionsRef.current) {
                    const dot = localHit.dot(item.pos) / HUBS_RADIUS;
                    if (dot > bestDot) {
                        bestDot = dot;
                        bestHub = item.hub;
                    }
                }
                return bestHub ? { hub: bestHub, x: localX, y: localY } : null;
            };

            // Pointer Interaction (Drag Rotate + Inertia + Hover Tooltip + Click Select/Deselect)
            const domEl = renderer.domElement;

            const onPointerDown = (e: PointerEvent) => {
                if (e.button !== 0) return;
                const st = stateRef.current;
                st.isDragging = true;
                st.isFlying = false;
                st.velX = 0;
                st.velY = 0;
                st.lastPointerX = e.clientX;
                st.lastPointerY = e.clientY;
                st.downPointerX = e.clientX;
                st.downPointerY = e.clientY;
                domEl.style.cursor = 'grabbing';
                try {
                    domEl.setPointerCapture(e.pointerId);
                } catch {}
            };

            const onPointerMove = (e: PointerEvent) => {
                const st = stateRef.current;
                if (st.isDragging) {
                    const dx = e.clientX - st.lastPointerX;
                    const dy = e.clientY - st.lastPointerY;
                    st.lastPointerX = e.clientX;
                    st.lastPointerY = e.clientY;

                    const speed = 0.0044 * (st.camZ / DEFAULT_CAMERA_Z);
                    st.rotY += dx * speed;
                    st.rotX = Math.max(-1.28, Math.min(1.28, st.rotX + dy * speed));
                    st.targetRotX = st.rotX;
                    st.targetRotY = st.rotY;
                    st.velY = dx * speed * 0.7;
                    st.velX = dy * speed * 0.7;
                    hoverSprite.visible = false;
                    if (st.hoveredHubId !== null) {
                        st.hoveredHubId = null;
                        setHoveredTooltip(null);
                    }
                    return;
                }

                const hit = findHubAtClientPoint(e.clientX, e.clientY);
                if (hit) {
                    domEl.style.cursor = 'pointer';
                    const p = latLngToVec3(hit.hub.lat, hit.hub.lng, HUBS_RADIUS + 0.004);
                    hoverSprite.position.copy(p);
                    hoverSprite.visible = true;
                    st.hoveredHubId = hit.hub.id;
                    setHoveredTooltip({
                        id: hit.hub.id,
                        city: hit.hub.city,
                        countryName: hit.hub.countryName,
                        flag: hit.hub.flag,
                        symbol: hit.hub.primaryIndex.symbol,
                        x: hit.x,
                        y: hit.y
                    });
                } else {
                    domEl.style.cursor = 'grab';
                    hoverSprite.visible = false;
                    if (st.hoveredHubId !== null) {
                        st.hoveredHubId = null;
                        setHoveredTooltip(null);
                    }
                }
            };

            const onPointerUp = (e: PointerEvent) => {
                const st = stateRef.current;
                if (!st.isDragging) return;
                st.isDragging = false;
                domEl.style.cursor = 'grab';
                try {
                    domEl.releasePointerCapture(e.pointerId);
                } catch {}

                const moved = Math.hypot(
                    e.clientX - st.downPointerX,
                    e.clientY - st.downPointerY
                );
                if (moved < 5) {
                    const hit = findHubAtClientPoint(e.clientX, e.clientY);
                    if (hit) {
                        setHoveredTooltip(null);
                        setActiveLabelHub(hit.hub);
                        onSelectHubRef.current(hit.hub);
                    } else {
                        // Clicking empty area hides the selected city label cleanly
                        setActiveLabelHub(null);
                    }
                }
            };

            const onPointerLeave = () => {
                const st = stateRef.current;
                if (!st.isDragging) {
                    hoverSprite.visible = false;
                    if (st.hoveredHubId !== null) {
                        st.hoveredHubId = null;
                        setHoveredTooltip(null);
                    }
                }
            };

            const onWheel = (e: WheelEvent) => {
                e.preventDefault();
                const st = stateRef.current;
                const delta = e.deltaY * 0.0022;
                st.targetCamZ = Math.max(MIN_CAMERA_Z, Math.min(MAX_CAMERA_Z, st.targetCamZ + delta));
            };

            domEl.addEventListener('pointerdown', onPointerDown);
            domEl.addEventListener('pointermove', onPointerMove);
            domEl.addEventListener('pointerup', onPointerUp);
            domEl.addEventListener('pointercancel', onPointerUp);
            domEl.addEventListener('pointerleave', onPointerLeave);
            domEl.addEventListener('wheel', onWheel, { passive: false });

            // Project ONLY the single active clicked/selected city label (zero clutter by default)
            const syncActiveLabel = () => {
                const el = activeLabelElRef.current;
                const hub = activeLabelHubRef.current;
                const w = container.clientWidth;
                const h = container.clientHeight;
                if (!el || !hub || w <= 0 || h <= 0) {
                    if (el) {
                        el.style.opacity = '0';
                        el.style.pointerEvents = 'none';
                    }
                    return;
                }

                earthGroup.updateMatrixWorld();
                const localPos = latLngToVec3(hub.lat, hub.lng, HUBS_RADIUS);
                tmpWorld.copy(localPos).applyMatrix4(earthGroup.matrixWorld);
                tmpNormal.copy(tmpWorld).normalize();
                tmpCamDir.copy(camera.position).sub(tmpWorld).normalize();

                // Hide when rotated behind the Earth
                if (tmpNormal.dot(tmpCamDir) < 0.16) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    return;
                }

                tmpWorld.project(camera);
                const sx = (tmpWorld.x * 0.5 + 0.5) * w;
                const sy = (-tmpWorld.y * 0.5 + 0.5) * h;

                if (sx < 12 || sx > w - 12 || sy < 12 || sy > h - 18) {
                    el.style.opacity = '0';
                    el.style.pointerEvents = 'none';
                    return;
                }

                el.style.transform = `translate3d(${(sx + 10).toFixed(1)}px, ${(sy - 12).toFixed(1)}px, 0)`;
                el.style.opacity = '1';
                el.style.pointerEvents = 'auto';
            };

            const resizeNow = () => {
                const w = container.clientWidth;
                const h = container.clientHeight;
                if (w <= 0 || h <= 0) return;
                camera.aspect = w / h;
                camera.updateProjectionMatrix();
                renderer.setSize(w, h);
                syncActiveLabel();
            };

            const ro = new ResizeObserver(resizeNow);
            ro.observe(container);

            sceneApiRef.current = {
                rebuildHubMarkers,
                updateSelectedSprite,
                resizeNow
            };

            const readyFailsafe = window.setTimeout(() => setIsGlobeReady(true), 450);

            let rafId = 0;
            let pulseTime = 0;

            const animate = () => {
                rafId = window.requestAnimationFrame(animate);
                const st = stateRef.current;

                if (st.isFlying) {
                    const diffY = Math.atan2(
                        Math.sin(st.targetRotY - st.rotY),
                        Math.cos(st.targetRotY - st.rotY)
                    );
                    st.rotY += diffY * 0.085;
                    st.rotX += (st.targetRotX - st.rotX) * 0.085;
                    if (Math.abs(diffY) < 0.0015 && Math.abs(st.targetRotX - st.rotX) < 0.0015) {
                        st.isFlying = false;
                    }
                } else if (!st.isDragging) {
                    st.rotY += st.velY;
                    st.rotX = Math.max(-1.28, Math.min(1.28, st.rotX + st.velX));
                    st.velX *= 0.92;
                    st.velY *= 0.92;
                    if (
                        Math.abs(st.velY) < 0.0001 &&
                        Math.abs(st.velX) < 0.0001 &&
                        !activeLabelHubRef.current
                    ) {
                        st.rotY += 0.0003;
                    }
                }

                st.camZ += (st.targetCamZ - st.camZ) * 0.12;
                camera.position.z = st.camZ;

                earthGroup.rotation.x = st.rotX;
                earthGroup.rotation.y = st.rotY;

                if (selectedSprite.visible) {
                    pulseTime += 0.035;
                    const s = 0.082 + Math.sin(pulseTime) * 0.012;
                    selectedSprite.scale.set(s, s, 1);
                }

                renderer.render(scene, camera);
                syncActiveLabel();
            };
            animate();

            return () => {
                window.cancelAnimationFrame(rafId);
                window.clearTimeout(readyFailsafe);
                borderAbort.abort();
                ro.disconnect();
                sceneApiRef.current = null;

                domEl.removeEventListener('pointerdown', onPointerDown);
                domEl.removeEventListener('pointermove', onPointerMove);
                domEl.removeEventListener('pointerup', onPointerUp);
                domEl.removeEventListener('pointercancel', onPointerUp);
                domEl.removeEventListener('pointerleave', onPointerLeave);
                domEl.removeEventListener('wheel', onWheel);

                if (hubInstancedMesh) hubInstancedMesh.dispose();
                if (borderLines) {
                    borderLines.geometry.dispose();
                    (borderLines.material as THREE.Material).dispose();
                }
                glowTex?.dispose();
                surfaceTex.dispose();
                lightsTex.dispose();
                limbGeo.dispose();
                limbMat.dispose();
                topoTex.dispose();
                earthGeo.dispose();
                earthMat.dispose();
                pinGeo.dispose();
                pinMat.dispose();
                selectedSpriteMat.dispose();
                hoverSpriteMat.dispose();
                renderer.dispose();

                if (domEl.parentNode === container) {
                    container.removeChild(domEl);
                }
            };
        }, []);

        // Rebuild hub instances when directory filter changes
        useEffect(() => {
            sceneApiRef.current?.rebuildHubMarkers();
        }, [hubs]);

        // Sync active glow sprite whenever activeLabelHub changes
        useEffect(() => {
            sceneApiRef.current?.updateSelectedSprite();
        }, [activeLabelHub]);

        // Fly camera & show label ONLY when user actively selects a hub (sidebar/search/globe), NOT on initial mount
        useEffect(() => {
            if (!didInitFocusedRef.current) {
                didInitFocusedRef.current = true;
                lastFocusedIdRef.current = focusedHub?.id || null;
                return;
            }

            if (!focusedHub) {
                lastFocusedIdRef.current = null;
                setActiveLabelHub(null);
                return;
            }

            if (focusedHub.id !== lastFocusedIdRef.current) {
                lastFocusedIdRef.current = focusedHub.id;
                setActiveLabelHub(focusedHub);
            }

            if (isHidden) return;
            const target = latLngToGroupRotation(focusedHub.lat, focusedHub.lng);
            const st = stateRef.current;
            st.targetRotX = target.x;
            st.targetRotY = target.y;
            st.targetCamZ = Math.min(st.targetCamZ, 2.85);
            st.velX = 0;
            st.velY = 0;
            st.isFlying = true;
        }, [focusedHub, isHidden]);

        // Resize smoothly when returning from hidden state
        useEffect(() => {
            if (!isHidden) {
                const t = window.setTimeout(() => {
                    sceneApiRef.current?.resizeNow();
                }, 40);
                return () => window.clearTimeout(t);
            }
        }, [isHidden]);

        const handleZoomIn = () => {
            const st = stateRef.current;
            st.targetCamZ = Math.max(MIN_CAMERA_Z, st.targetCamZ - 0.45);
        };

        const handleZoomOut = () => {
            const st = stateRef.current;
            st.targetCamZ = Math.min(MAX_CAMERA_Z, st.targetCamZ + 0.45);
        };

        const handleResetGlobalView = () => {
            // Hide active city label on Reset Vista
            setActiveLabelHub(null);
            setHoveredTooltip(null);

            const container = mountRef.current;
            const aspect =
                container && container.clientHeight > 0
                    ? container.clientWidth / container.clientHeight
                    : 1;
            const target = latLngToGroupRotation(DEFAULT_LAT, DEFAULT_LNG);
            const st = stateRef.current;
            st.targetRotX = target.x;
            st.targetRotY = target.y;
            st.targetCamZ = Math.max(DEFAULT_CAMERA_Z, 3.25 / Math.min(1, aspect));
            st.velX = 0;
            st.velY = 0;
            st.isFlying = true;
        };

        return (
            <div
                className={`${isHidden ? 'hidden' : 'block'} relative w-full h-full overflow-hidden`}
                style={{
                    background:
                        'radial-gradient(ellipse at 50% 50%, #09101D 0%, #06080D 62%, #05070B 100%)'
                }}
            >
                {/* Fine Discreet Deep-Space Starfield */}
                <div className="pointer-events-none absolute inset-0 overflow-hidden z-0">
                    {spaceStars.map((st) => (
                        <span
                            key={st.id}
                            className="absolute rounded-full bg-slate-200"
                            style={{
                                left: st.left,
                                top: st.top,
                                width: `${st.size}px`,
                                height: `${st.size}px`,
                                opacity: st.opacity
                            }}
                        />
                    ))}
                </div>

                {/* Native Three.js WebGL 3D Orbital Earth Canvas */}
                <div
                    ref={mountRef}
                    className={`relative z-10 w-full h-full transition-opacity duration-500 ${
                        isGlobeReady ? 'opacity-100' : 'opacity-0'
                    }`}
                />

                {/* Single Active City Label (shown ONLY after click / sidebar selection) */}
                <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
                    {activeLabelHub && (
                        <button
                            ref={activeLabelElRef}
                            type="button"
                            onClick={() => onSelectHub(activeLabelHub)}
                            style={{ opacity: 0, willChange: 'transform, opacity' }}
                            className="absolute top-0 left-0 bg-[#06080D]/85 border border-slate-700/60 px-2 py-0.5 rounded text-[11px] font-medium text-slate-100 shadow-lg backdrop-blur-sm cursor-pointer whitespace-nowrap inline-flex items-center gap-1.5"
                        >
                            <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] shrink-0" />
                            <span>{activeLabelHub.city}</span>
                        </button>
                    )}
                </div>

                {/* Clean City Hover Tooltip (Città • Paese) */}
                {hoveredTooltip && (
                    <div
                        className="pointer-events-none absolute z-40 px-3 py-1.5 rounded-xl bg-[#0B0F17]/95 backdrop-blur-xl border border-[#F59E0B]/45 shadow-[0_8px_24px_rgba(0,0,0,0.65)] flex items-center gap-2 font-mono whitespace-nowrap"
                        style={{
                            left: Math.max(12, hoveredTooltip.x + 14),
                            top: Math.max(12, hoveredTooltip.y - 38)
                        }}
                    >
                        <span className="text-sm leading-none">{hoveredTooltip.flag}</span>
                        <span className="text-[11px] font-bold text-white">
                            {hoveredTooltip.city} • {hoveredTooltip.countryName}
                        </span>
                        {hoveredTooltip.symbol && (
                            <span className="text-[9px] font-bold text-[#FDE68A] bg-[#F59E0B]/20 px-1.5 py-0.5 rounded">
                                {hoveredTooltip.symbol}
                            </span>
                        )}
                    </div>
                )}

                {/* Minimalist Bottom-Left Zoom (+ / -) & Reset Global View Controls */}
                <div className="absolute left-3.5 bottom-20 md:bottom-5 z-30 flex items-center gap-1.5">
                    <div className="flex flex-col gap-1.5">
                        <button
                            type="button"
                            onClick={handleZoomIn}
                            className="w-9 h-9 rounded-xl bg-[#0B101B]/90 hover:bg-[#131B2E] border border-slate-400/20 hover:border-[#F59E0B]/70 text-slate-200 hover:text-[#FDE68A] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom avanti"
                            aria-label="Zoom avanti"
                        >
                            <Plus className="w-4 h-4" />
                        </button>
                        <button
                            type="button"
                            onClick={handleZoomOut}
                            className="w-9 h-9 rounded-xl bg-[#0B101B]/90 hover:bg-[#131B2E] border border-slate-400/20 hover:border-[#F59E0B]/70 text-slate-200 hover:text-[#FDE68A] flex items-center justify-center backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                            title="Zoom indietro"
                            aria-label="Zoom indietro"
                        >
                            <Minus className="w-4 h-4" />
                        </button>
                    </div>

                    <button
                        type="button"
                        onClick={handleResetGlobalView}
                        className="self-end h-9 px-3 rounded-xl bg-[#0B101B]/90 hover:bg-[#131B2E] border border-slate-400/20 hover:border-[#F59E0B]/70 text-[10px] font-mono font-bold text-slate-200 hover:text-[#FDE68A] flex items-center gap-1.5 backdrop-blur-xl shadow-lg active:scale-95 transition cursor-pointer"
                        title="Reset Vista Globale"
                    >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span className="hidden sm:inline">Reset Vista</span>
                    </button>
                </div>

                {/* Bottom-Right Orbital Telemetry Badge */}
                <div className="pointer-events-none absolute right-3.5 bottom-20 md:bottom-5 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-[#0B101B]/88 border border-slate-400/20 backdrop-blur-xl text-[10px] font-mono font-bold text-slate-200 shadow-xl">
                    <Globe className="w-3 h-3 text-[#FACC15]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-[#F59E0B] shadow-[0_0_8px_#F59E0B]" />
                    <span>
                        {UNIQUE_COUNTRIES_COUNT} PAESI · {hubs.length} HUB · EARTH ORBITAL 3D · v4
                    </span>
                </div>
            </div>
        );
    }
);

Mapbox3DGlobe.displayName = 'Mapbox3DGlobe';
export default Mapbox3DGlobe;
