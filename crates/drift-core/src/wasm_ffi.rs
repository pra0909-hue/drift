use crate::world::{
    DriftWorld, AGENT_STRIDE, CHRONICLE_STRIDE, FLOTSAM_STRIDE, FOCUS_LEN, ISLAND_STRIDE,
    MAX_CHRONICLE, MAX_FLOTSAM, MAX_ISLANDS, MAX_POP, MAX_STRUCTS, OVERHEARD_LEN, STRUCT_STRIDE,
    TELEMETRY_LEN, TILE_STRIDE, WILDLIFE_STRIDE,
};

#[no_mangle]
pub extern "C" fn drift_create(seed: u32, grid_size: u32) -> *mut DriftWorld {
    let w = DriftWorld::new(seed, grid_size as usize);
    Box::into_raw(Box::new(w))
}

#[no_mangle]
pub extern "C" fn drift_destroy(ptr: *mut DriftWorld) {
    if !ptr.is_null() {
        unsafe {
            drop(Box::from_raw(ptr));
        }
    }
}

#[no_mangle]
pub extern "C" fn drift_step_n(ptr: *mut DriftWorld, steps: u32) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.step_n(steps);
    }
}

#[no_mangle]
pub extern "C" fn drift_fast_forward_years(ptr: *mut DriftWorld, years: u32) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.fast_forward_years(years);
    }
}

#[no_mangle]
pub extern "C" fn drift_step_realtime(ptr: *mut DriftWorld, dt_sec: f64, speed_mult: f64) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.step_realtime(dt_sec, speed_mult)
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_intervene(ptr: *mut DriftWorld, tx: u32, ty: u32, tool_id: u32) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.apply_minimal_intervention(tx as usize, ty as usize, tool_id) as u32
    } else {
        2
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_by_id(ptr: *mut DriftWorld, id: u32) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        if w.focus_by_id(id) { 1 } else { 0 }
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_island_rep(ptr: *mut DriftWorld, island_id: u32) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.focus_island_representative(island_id as u8)
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_nearest(ptr: *mut DriftWorld, fx: f32, fy: f32, max_dist: f32) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.focus_nearest(fx, fy, max_dist)
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_pick_interesting(ptr: *mut DriftWorld) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.focus_pick_interesting()
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_clear(ptr: *mut DriftWorld) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.focus_clear();
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_receive_voice(ptr: *mut DriftWorld, sentiment: f32) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.focus_receive_voice(sentiment);
    }
}

#[no_mangle]
pub extern "C" fn drift_focus_clear_events(ptr: *mut DriftWorld) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.focus_clear_events();
    }
}

#[no_mangle]
pub extern "C" fn drift_lookup_agent_pos(ptr: *mut DriftWorld, id: u32) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        if w.lookup_agent_pos(id) { 1 } else { 0 }
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_grid_size(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.n as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_telemetry_ptr(ptr: *const DriftWorld) -> *const f64 {
    unsafe { ptr.as_ref().map(|w| w.telemetry_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_telemetry_len() -> u32 {
    TELEMETRY_LEN as u32
}

#[no_mangle]
pub extern "C" fn drift_island_ptr(ptr: *const DriftWorld) -> *const f64 {
    unsafe { ptr.as_ref().map(|w| w.island_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_island_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.island_count.min(MAX_ISLANDS) as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_island_stride() -> u32 {
    ISLAND_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_tile_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.tile_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_tile_stride() -> u32 {
    TILE_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_struct_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.struct_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_struct_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.struct_packed_count.min(MAX_STRUCTS) as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_struct_stride() -> u32 {
    STRUCT_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_flotsam_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.flotsam_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_flotsam_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.flotsam_packed_count.min(MAX_FLOTSAM) as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_flotsam_stride() -> u32 {
    FLOTSAM_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_agent_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.agent_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_agent_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.agents.len().min(MAX_POP) as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_agent_stride() -> u32 {
    AGENT_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_wildlife_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.wildlife_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_wildlife_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.wildlife_packed_count as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_wildlife_stride() -> u32 {
    WILDLIFE_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_focus_ptr(ptr: *const DriftWorld) -> *const f64 {
    unsafe { ptr.as_ref().map(|w| w.focus_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_focus_len() -> u32 {
    FOCUS_LEN as u32
}

#[no_mangle]
pub extern "C" fn drift_chronicle_ptr(ptr: *const DriftWorld) -> *const f64 {
    unsafe { ptr.as_ref().map(|w| w.chronicle_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_chronicle_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.chronicle.len().min(MAX_CHRONICLE) as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_chronicle_stride() -> u32 {
    CHRONICLE_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_overheard_ptr(ptr: *const DriftWorld) -> *const f64 {
    unsafe { ptr.as_ref().map(|w| w.overheard_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_overheard_len() -> u32 {
    OVERHEARD_LEN as u32
}

#[no_mangle]
pub extern "C" fn drift_agent_pos_scratch_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.agent_pos_scratch.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_raft_ptr(ptr: *const DriftWorld) -> *const f32 {
    unsafe { ptr.as_ref().map(|w| w.raft_packed.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_raft_count(ptr: *const DriftWorld) -> u32 {
    unsafe { ptr.as_ref().map(|w| w.raft_packed_count.min(crate::world::MAX_RAFTS) as u32).unwrap_or(0) }
}

#[no_mangle]
pub extern "C" fn drift_raft_stride() -> u32 {
    crate::world::RAFT_STRIDE as u32
}

#[no_mangle]
pub extern "C" fn drift_advance_morning(ptr: *mut DriftWorld) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.advance_next_morning();
    }
}

#[no_mangle]
pub extern "C" fn drift_advance_seasons(ptr: *mut DriftWorld, seasons: u32) {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.advance_seasons(seasons);
    }
}

#[no_mangle]
pub extern "C" fn drift_save_snapshot(ptr: *mut DriftWorld) -> u32 {
    if let Some(w) = unsafe { ptr.as_mut() } {
        w.encode_state().1 as u32
    } else {
        0
    }
}

#[no_mangle]
pub extern "C" fn drift_save_ptr(ptr: *const DriftWorld) -> *const u8 {
    unsafe { ptr.as_ref().map(|w| w.save_buf.as_ptr()).unwrap_or(core::ptr::null()) }
}

#[no_mangle]
pub extern "C" fn drift_alloc_bytes(len: u32) -> *mut u8 {
    if len == 0 || len > 4_194_304 {
        return core::ptr::null_mut();
    }
    let mut v = Vec::<u8>::with_capacity(len as usize);
    let p = v.as_mut_ptr();
    core::mem::forget(v);
    p
}

#[no_mangle]
pub extern "C" fn drift_free_bytes(ptr: *mut u8, len: u32) {
    if !ptr.is_null() && len > 0 {
        unsafe {
            drop(Vec::from_raw_parts(ptr, 0, len as usize));
        }
    }
}

#[no_mangle]
pub extern "C" fn drift_restore_snapshot(buf: *const u8, len: u32) -> *mut DriftWorld {
    if buf.is_null() || len < 12 || len > 4_194_304 {
        return core::ptr::null_mut();
    }
    let slice = unsafe { core::slice::from_raw_parts(buf, len as usize) };
    match DriftWorld::decode_state(slice) {
        Some(w) => Box::into_raw(Box::new(w)),
        None => core::ptr::null_mut(),
    }
}
