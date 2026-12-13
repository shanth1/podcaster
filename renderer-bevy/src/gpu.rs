use super::{Layout, MAX_INPUT, SIZE};
use bevy_ecs::prelude::Resource;
use std::sync::mpsc;
use wgpu::*;

#[derive(Resource)]
pub struct Gpu {
    device: Device,
    queue: Queue,
    pipeline: ComputePipeline,
    group: BindGroup,
    inputs: [Buffer; 2],
    params: Buffer,
    output: Buffer,
    readback: Buffer,
}

type Result<T> = std::result::Result<T, Box<dyn std::error::Error>>;

impl Gpu {
    pub fn new() -> Result<Self> {
        let instance = Instance::default();
        let adapter = pollster::block_on(instance.request_adapter(&RequestAdapterOptions {
            power_preference: PowerPreference::HighPerformance,
            ..Default::default()
        }))?;
        let info = adapter.get_info();
        eprintln!("Bevy renderer · {} · {:?}", info.name, info.backend);
        let (device, queue) =
            pollster::block_on(adapter.request_device(&DeviceDescriptor::default()))?;
        let shader = device.create_shader_module(ShaderModuleDescriptor {
            label: Some("station"),
            source: ShaderSource::Wgsl(include_str!("scene.wgsl").into()),
        });
        let pipeline = device.create_compute_pipeline(&ComputePipelineDescriptor {
            label: Some("compose"),
            layout: None,
            module: &shader,
            entry_point: Some("compose"),
            compilation_options: Default::default(),
            cache: None,
        });
        let buf = |size: usize, usage| {
            device.create_buffer(&BufferDescriptor {
                label: None,
                size: size as u64,
                usage,
                mapped_at_creation: false,
            })
        };
        let params = buf(
            size_of::<Layout>(),
            BufferUsages::UNIFORM | BufferUsages::COPY_DST,
        );
        let inputs =
            std::array::from_fn(|_| buf(MAX_INPUT, BufferUsages::STORAGE | BufferUsages::COPY_DST));
        let output = buf(SIZE, BufferUsages::STORAGE | BufferUsages::COPY_SRC);
        let readback = buf(SIZE, BufferUsages::MAP_READ | BufferUsages::COPY_DST);
        let entries: Vec<_> = [&params, &inputs[0], &inputs[1], &output]
            .into_iter()
            .enumerate()
            .map(|(i, b)| BindGroupEntry {
                binding: i as u32,
                resource: b.as_entire_binding(),
            })
            .collect();
        let group = device.create_bind_group(&BindGroupDescriptor {
            label: None,
            layout: &pipeline.get_bind_group_layout(0),
            entries: &entries,
        });
        Ok(Self {
            device,
            queue,
            pipeline,
            group,
            inputs,
            params,
            output,
            readback,
        })
    }
    pub fn draw(&self, layout: &Layout, sources: &[Vec<u8>; 2], out: &mut Vec<u8>) -> Result<()> {
        self.queue
            .write_buffer(&self.params, 0, bytemuck::bytes_of(layout));
        for (src, buffer) in sources.iter().zip(&self.inputs) {
            if !src.is_empty() {
                self.queue.write_buffer(buffer, 0, src);
            }
        }
        let mut encoder = self
            .device
            .create_command_encoder(&CommandEncoderDescriptor::default());
        {
            let mut pass = encoder.begin_compute_pass(&ComputePassDescriptor::default());
            pass.set_pipeline(&self.pipeline);
            pass.set_bind_group(0, &self.group, &[]);
            pass.dispatch_workgroups((SIZE / 256) as u32, 1, 1);
        }
        encoder.copy_buffer_to_buffer(&self.output, 0, &self.readback, 0, SIZE as u64);
        self.queue.submit([encoder.finish()]);
        let mapped = self.readback.slice(..);
        let (tx, rx) = mpsc::channel();
        mapped.map_async(MapMode::Read, move |v| {
            let _ = tx.send(v);
        });
        self.device
            .poll(PollType::Wait)
            .map_err(|e| format!("GPU poll failed: {e:?}"))?;
        rx.recv()??;
        out.clear();
        out.extend_from_slice(&mapped.get_mapped_range());
        self.readback.unmap();
        Ok(())
    }
}
