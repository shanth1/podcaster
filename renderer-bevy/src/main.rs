use bevy_app::{App, Update};
use bevy_ecs::prelude::*;
use bevy_math::{Quat, Vec3};
use bytemuck::{Pod, Zeroable};
use std::{
    io::{self, Read, Write},
    time::Instant,
};

mod gpu;
use gpu::Gpu;

const SIZE: usize = 1280 * 720 * 3 / 2;
const MAX_INPUT: usize = 128 << 20;
const SLOTS: usize = 18;
const HEADER: usize = 16 + SLOTS * (16 + 32);

#[repr(C)]
#[derive(Resource, Clone, Copy, Pod, Zeroable, Default)]
struct Layout {
    // Frame number, panel count, protocol version, color effect.
    info: [u32; 4],
    dimensions: [[u32; 4]; SLOTS],
    panels: [[u32; 8]; SLOTS],
    basis: [[f32; 4]; 3],
}

impl Layout {
    fn lengths(&mut self) -> io::Result<[usize; SLOTS]> {
        let count = self.info[1] as usize;
        if self.info[2] != 2 || count > SLOTS || self.info[3] > 2 {
            return Err(io::Error::other("invalid layout"));
        }
        for panel in &self.panels[..count] {
            if panel[4] as usize >= SLOTS
                || panel[5] > 1
                || panel[2] == 0
                || panel[3] == 0
                || panel[0].saturating_add(panel[2]) > 1280
                || panel[1].saturating_add(panel[3]) > 720
            {
                return Err(io::Error::other("invalid panel"));
            }
        }
        let mut sizes = [0; SLOTS];
        let mut offset = 0;
        for (dim, size) in self.dimensions.iter_mut().zip(&mut sizes) {
            let w = dim[0] as usize;
            let h = dim[1] as usize;
            if w > 3840 || h > 2160 || !(w | h).is_multiple_of(2) || (w == 0) != (h == 0) {
                return Err(io::Error::other("invalid I420 dimensions"));
            }
            *size = w * h * 3 / 2;
            dim[2] = offset as u32;
            offset += size.next_multiple_of(4);
            if offset > MAX_INPUT {
                return Err(io::Error::other("oversized input buffer"));
            }
        }
        Ok(sizes)
    }
}

#[derive(Component)]
struct Orbit {
    radians_per_second: f32,
    tilt: f32,
}

#[derive(Resource, Default)]
struct Video {
    sources: Vec<u8>,
    output: Vec<u8>,
    error: Option<String>,
}

fn rotate(camera: Single<&Orbit>, mut layout: ResMut<Layout>) {
    let yaw = 0.48 + camera.radians_per_second * layout.info[0] as f32 / 25.0;
    let rotation = Quat::from_rotation_y(yaw) * Quat::from_rotation_x(-camera.tilt);
    layout.basis = [Vec3::X, Vec3::Y, Vec3::Z].map(|v| (rotation * v).extend(0.0).to_array());
}

fn compose(layout: Res<Layout>, gpu: Res<Gpu>, mut video: ResMut<Video>) {
    let video = &mut *video;
    if let Err(e) = gpu.draw(&layout, &video.sources, &mut video.output) {
        video.error = Some(e.to_string());
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let benchmark = std::env::args().nth(1).as_deref() == Some("--benchmark");
    let mut app = App::new();
    app.insert_resource(Gpu::new()?)
        .init_resource::<Video>()
        .init_resource::<Layout>()
        .add_systems(Update, (rotate, compose).chain());
    app.world_mut().spawn(Orbit {
        radians_per_second: 0.32,
        tilt: 0.28,
    });
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut timings = Vec::new();
    for frame in 0u32.. {
        let mut layout = Layout::default();
        if benchmark {
            if frame == 130 {
                break;
            }
            layout.info = [frame, 2, 2, 0];
            layout.dimensions[..2].fill([1280, 720, 0, 0]);
            layout.panels[0] = [0, 0, 720, 720, 0, 1, 0, 0];
            layout.panels[1] = [740, 90, 500, 540, 1, 0, 0, 0];
        } else {
            let header = &mut bytemuck::bytes_of_mut(&mut layout)[..HEADER];
            if input.read(&mut header[..1])? == 0 {
                break;
            }
            input.read_exact(&mut header[1..])?;
        }
        let lengths = layout.lengths()?;
        let mut video = app.world_mut().resource_mut::<Video>();
        let total = lengths.iter().map(|n| n.next_multiple_of(4)).sum();
        video.sources.resize(total, 0);
        for (i, n) in lengths.into_iter().enumerate() {
            if n == 0 {
                continue;
            }
            let start = layout.dimensions[i][2] as usize;
            let src = &mut video.sources[start..start + n];
            if benchmark {
                src.fill(if i == 0 { 86 } else { 192 })
            } else {
                input.read_exact(src)?;
            }
        }
        *app.world_mut().resource_mut::<Layout>() = layout;
        let started = Instant::now();
        app.update();
        let mut video = app.world_mut().resource_mut::<Video>();
        if let Some(reason) = video.error.take() {
            return Err(reason.into());
        }
        if benchmark {
            if frame >= 10 {
                timings.push(started.elapsed().as_secs_f64() * 1000.0)
            }
            assert_eq!(video.output[360 * 1280 + 1000], 192);
            assert!(video.output[..1280 * 720].contains(&86));
        } else {
            output.write_all(&video.output)?;
            output.flush()?;
        }
    }
    if benchmark {
        timings.sort_by(f64::total_cmp);
        eprintln!(
            "720p cube with two inputs, 120 frames, mean {:.2} ms, p95 {:.2} ms",
            timings.iter().sum::<f64>() / 120.,
            timings[113]
        );
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn input_limits() {
        let mut layout = Layout {
            info: [0, 0, 2, 0],
            ..Default::default()
        };
        layout.dimensions[0] = [640, 480, 0, 0];
        layout.dimensions[1] = [2, 2, 0, 0];
        assert_eq!(layout.lengths().unwrap()[..2], [460800, 6]);
        assert_eq!(layout.dimensions[2][2], 460808);
        layout.dimensions[0][0] = 641;
        assert!(layout.lengths().is_err());
        layout.dimensions.fill([3840, 2160, 0, 0]);
        assert!(layout.lengths().is_err());
        layout.dimensions.fill([1280, 720, 0, 0]);
        layout.info[1] = 18;
        layout.panels.fill([0, 0, 100, 100, 17, 0, 0, 0]);
        assert!(layout.lengths().is_ok());
        layout.panels[0][4] = 18;
        assert!(layout.lengths().is_err());
        layout.info[2] = 1;
        assert!(layout.lengths().is_err());
        assert_eq!(std::mem::offset_of!(Layout, basis), HEADER);
    }
}
