struct Panel { rect: vec4u, opts: vec4u }
struct Layout {
    info: vec4u,
    dimensions: vec4u,
    panels: array<Panel, 8>,
    basis: array<vec4f, 3>,
}
@group(0) @binding(0) var<uniform> scene: Layout;
@group(0) @binding(1) var<storage, read> host: array<u32>;
@group(0) @binding(2) var<storage, read> guest: array<u32>;
@group(0) @binding(3) var<storage, read_write> result: array<u32>;

// A negative depth means the ray missed the cube.
fn cube(offset: vec2f, focal: f32) -> vec3f {
    let origin = scene.basis[2].xyz * 5.;
    let ray = (scene.basis[0].xyz * offset.x - scene.basis[1].xyz * offset.y) / focal - scene.basis[2].xyz;
    let a = (-vec3f(1.) - origin) / ray;
    let b = (vec3f(1.) - origin) / ray;
    let near = min(a, b);
    let far = max(a, b);
    let t = max(near.x, max(near.y, near.z));
    if t < 0. || t > min(far.x, min(far.y, far.z)) { return vec3f(-1.); }
    let p = origin + ray * t;
    if t == near.x { return vec3f(-p.z * sign(origin.x), -p.y, t); }
    if t == near.y { return vec3f(p.x, p.z * sign(origin.y), t); }
    return vec3f(p.x * sign(origin.z), -p.y, t);
}

fn pixel(index: u32) -> u32 {
    let plane = u32(index >= 921600u) + u32(index >= 1152000u);
    let scale = select(2u, 1u, plane == 0u);
    let stride = 1280u / scale;
    let local = select(index, (index - 921600u) % 230400u, plane > 0u);
    let pos = (vec2f(f32(local % stride), f32(local / stride)) + 0.5) * f32(scale);
    for (var i = scene.info.y; i > 0u; i--) {
        let panel = scene.panels[i - 1u];
        let size = vec2f(panel.rect.zw);
        let xy = pos - vec2f(panel.rect.xy);
        if any(xy < vec2f(0.)) || any(xy >= size) { continue; }
        let start = xy - size * 0.5;
        let first = panel.opts.x == 0u;
        let dim = select(scene.dimensions.zw, scene.dimensions.xy, first);
        let src = vec2f(dim);
        var p = start * min(src.x / size.x, src.y / size.y);
        if panel.opts.y == 1u {
            let hit = cube(start, 1.22 * min(size.x, size.y));
            if hit.z < 0. { continue; }
            if max(abs(hit.x), abs(hit.y)) > 0.978 { return vec3u(213, 124, 91)[plane]; }
            p = hit.xy * min(src.x, src.y) * 0.5;
        }
        if dim.x == 0u { return vec3u(54, 128, 128)[plane]; }
        let uv = vec2u(clamp(p + src * 0.5, vec2f(0.), src - 1.)) / scale;
        let area = dim.x * dim.y;
        let base = select(0u, area + (plane - 1u) * (area / 4u), plane > 0u);
        let addr = base + uv.y * (dim.x / scale) + uv.x;
        var word: u32;
        if first { word = host[addr / 4u]; } else { word = guest[addr / 4u]; }
        return (word >> ((addr % 4u) * 8u)) & 255u;
    }
    return vec3u(25, 134, 124)[plane];
}

@compute @workgroup_size(64)
fn compose(@builtin(global_invocation_id) id: vec3u) {
    let i = id.x * 4u;
    result[id.x] = pixel(i) | (pixel(i + 1u) << 8u) | (pixel(i + 2u) << 16u) | (pixel(i + 3u) << 24u);
}
