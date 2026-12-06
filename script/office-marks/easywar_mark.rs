//! Емблема застосунку EasyWAR (EasyGreen, EasyDoc або EasySlide) у шапці редактора.
//! Пікселі — сирі RGBA 96×96 з script/office-marks/render.mjs; build.sh кладе потрібний файл
//! поруч як `easywar_mark.rgba`. Текстура створюється один раз і живе в пам'яті egui.
use egui::{ColorImage, Id, TextureHandle, TextureOptions, Ui, vec2};

const SIZE: usize = 96;
const PIXELS: &[u8] = include_bytes!("easywar_mark.rgba");
const _: () = assert!(PIXELS.len() == SIZE * SIZE * 4, "емблема — RGBA 96×96");

/// Малює емблему квадратом `side` точок у поточному рядку.
pub fn show(ui: &mut Ui, side: f32) {
    let id = Id::new("easywar_app_mark");
    let ctx = ui.ctx().clone();
    let texture = ctx.data_mut(|d| d.get_temp::<TextureHandle>(id)).unwrap_or_else(|| {
        let image = ColorImage::from_rgba_unmultiplied([SIZE, SIZE], PIXELS);
        let texture = ctx.load_texture("easywar_app_mark", image, TextureOptions::LINEAR);
        ctx.data_mut(|d| d.insert_temp(id, texture.clone()));
        texture
    });
    ui.add(egui::Image::new((texture.id(), vec2(side, side))));
}
