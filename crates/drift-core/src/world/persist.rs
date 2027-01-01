//! Pure-Rust little-endian binary persistence codec for DRIFT v0.3 auto-save & away catch-up.
//! Zero external crates; deterministic across x86_64 and wasm32.

use super::*;
use crate::rng::Mulberry32;

const MAGIC: &[u8; 4] = b"DRFT";
const FORMAT_VER: u16 = 3;

struct BinWriter<'a> {
    out: &'a mut Vec<u8>,
}

impl<'a> BinWriter<'a> {
    fn u8(&mut self, v: u8) { self.out.push(v); }
    fn bool(&mut self, v: bool) { self.out.push(if v { 1 } else { 0 }); }
    fn u16(&mut self, v: u16) { self.out.extend_from_slice(&v.to_le_bytes()); }
    fn u32(&mut self, v: u32) { self.out.extend_from_slice(&v.to_le_bytes()); }
    fn u64(&mut self, v: u64) { self.out.extend_from_slice(&v.to_le_bytes()); }
    fn f32(&mut self, v: f32) { self.out.extend_from_slice(&v.to_le_bytes()); }
    fn f64(&mut self, v: f64) { self.out.extend_from_slice(&v.to_le_bytes()); }
    fn unit_u8(&mut self, v: f32) {
        self.out.push((v.clamp(0.0, 1.0) * 255.0).round() as u8);
    }
}

struct BinReader<'a> {
    data: &'a [u8],
    pos: usize,
}

impl<'a> BinReader<'a> {
    fn take(&mut self, n: usize) -> Option<&'a [u8]> {
        let end = self.pos.checked_add(n)?;
        let s = self.data.get(self.pos..end)?;
        self.pos = end;
        Some(s)
    }
    fn u8(&mut self) -> Option<u8> { Some(self.take(1)?[0]) }
    fn bool(&mut self) -> Option<bool> { Some(self.u8()? != 0) }
    fn u16(&mut self) -> Option<u16> { Some(u16::from_le_bytes(self.take(2)?.try_into().ok()?)) }
    fn u32(&mut self) -> Option<u32> { Some(u32::from_le_bytes(self.take(4)?.try_into().ok()?)) }
    fn u64(&mut self) -> Option<u64> { Some(u64::from_le_bytes(self.take(8)?.try_into().ok()?)) }
    fn f32(&mut self) -> Option<f32> { Some(f32::from_bits(self.u32()?)) }
    fn f64(&mut self) -> Option<f64> { Some(f64::from_bits(self.u64()?)) }
    fn unit_u8(&mut self) -> Option<f32> { Some((self.u8()? as f32) / 255.0) }
}

impl DriftWorld {
    pub fn encode_state(&mut self) -> (*const u8, usize) {
        let mut buf = core::mem::take(&mut self.save_buf);
        buf.clear();
        buf.reserve(40_000);
        let mut w = BinWriter { out: &mut buf };

        // Header
        w.out.extend_from_slice(MAGIC);
        w.u16(FORMAT_VER);
        w.u32(self.seed);
        w.u16(self.n as u16);

        // PRNG states
        w.u32(self.env_rng.state_u32());
        w.u32(self.agent_rng.state_u32());
        w.u32(self.evo_rng.state_u32());

        // SRP v6.0 & Boundary Guard
        self.srp.write_state(w.out);
        self.guard.write_state(w.out);

        // Clock, weather, disaster
        w.u64(self.tick);
        w.u64(self.ticks_per_season);
        w.u32(self.season);
        w.u32(self.year);
        w.u32(self.day_of_year);
        w.f64(self.day_seconds);
        w.f64(self.realtime_macro_accum);
        w.u8(self.weather_kind);
        w.f32(self.weather_intensity);
        w.u32(self.weather_timer);
        w.f64(self.humidity);
        if let Some(ref d) = self.disaster {
            w.bool(true);
            w.u8(d.kind);
            w.u8(d.island_id);
            w.u32(d.ticks_left);
            w.u32(d.total_ticks);
        } else {
            w.bool(false);
        }
        w.u32(self.disaster_cooldown);

        // Global counters & focus state
        w.u32(self.next_agent_id);
        w.u32(self.next_raft_id);
        w.u32(self.chronicle_seq);
        w.u32(self.total_births);
        w.u32(self.total_deaths);
        w.u32(self.total_graves);
        w.u32(self.total_voyages);
        w.u32(self.total_first_contacts);
        w.u32(self.total_recolonizations);
        w.bool(self.all_extinct);
        w.u32(self.epilogue_year);
        w.u32(self.last_survivor_name_seed);
        w.f32(self.last_survivor_age);
        w.u8(self.last_survivor_island);
        w.u32(self.pebble_budget);
        w.u32(self.pebble_max);
        w.u32(self.pebble_recharge_ticks);

        w.u32(self.focused_agent_id);
        w.u32(self.focus_gen_hops);
        w.u32(self.focus_events);
        w.f32(self.focus_vortex_ttl);
        w.f32(self.focus_bias_scent);
        w.f32(self.focus_bias_fear);
        w.u8(self.focus_ancestor_cause);
        w.u32(self.focus_ancestor_name_seed);
        w.u32(self.focus_pick_nonce);
        w.u16(self.focus_last_x as u16);
        w.u16(self.focus_last_y as u16);

        // Island dynamic metadata
        w.u8(self.island_count as u8);
        for i in 0..self.island_count {
            let isl = &self.islands[i];
            w.u32(isl.pop);
            w.u32(isl.peak_pop);
            w.u32(isl.fires_lit);
            w.u32(isl.huts);
            w.u32(isl.prey);
            w.u32(isl.beasts);
            let flags = (isl.extinct_logged as u8)
                | ((isl.first_fire_logged as u8) << 1)
                | ((isl.first_birth_logged as u8) << 2)
                | ((isl.first_hut_logged as u8) << 3)
                | ((isl.prey_extinct_logged as u8) << 4)
                | ((isl.foreign_wreck_logged as u8) << 5)
                | ((isl.had_prey as u8) << 6);
            w.u8(flags);
            w.u32(isl.max_gen);
            w.u32(isl.last_survivor_name_seed);
            w.f32(isl.last_survivor_age);
            w.u8(isl.contacts_mask);
            w.u16(isl.raft_cooldown);
            w.u32(isl.voyages_launched);
        }

        // Dynamic land tiles (freshwater, fruit, timber, herb, scar, soil_expose, spring_boost)
        for ci in 0..self.cells {
            if self.island_map[ci] >= 0 {
                w.unit_u8(self.freshwater[ci]);
                w.unit_u8(self.fruit[ci]);
                w.unit_u8(self.timber[ci]);
                w.unit_u8(self.herb[ci]);
                w.unit_u8(self.scar[ci]);
                w.unit_u8(self.soil_expose[ci]);
                w.unit_u8(self.spring_boost[ci]);
            } else if self.elev[ci] >= 0.03 {
                w.unit_u8(self.fish[ci]);
            }
        }

        // Structures
        let sc = self.structs.len().min(MAX_STRUCTS);
        w.u16(sc as u16);
        for st in self.structs.iter().take(sc) {
            w.u16(st.x as u16);
            w.u16(st.y as u16);
            w.u8(st.island_id);
            w.u8(st.kind);
            w.f32(st.fuel_or_hp);
            w.f32(st.max_val);
            w.u32(st.extra);
            w.f32(st.age_years);
            w.u32(st.owner_seed);
            w.u8(st.owner_meta);
            w.u32(st.built_year);
            w.f32(st.owner_age);
        }

        // Flotsam
        let fc = self.flotsam.len().min(MAX_FLOTSAM);
        w.u16(fc as u16);
        for fl in self.flotsam.iter().take(fc) {
            w.u16(fl.x as u16);
            w.u16(fl.y as u16);
            w.u8(fl.island_id);
            w.u8(fl.kind);
            w.u32(fl.ttl);
        }

        // Agents
        let ac = self.agents.len().min(MAX_POP);
        w.u16(ac as u16);
        for ag in self.agents.iter().take(ac) {
            w.u32(ag.id);
            w.u32(ag.name_seed);
            w.u8(ag.island_id);
            w.u32(ag.parent_id);
            w.u32(ag.partner_id);
            w.u32(ag.cohabit_target_id);
            w.f32(ag.cohabit_score);
            w.u32(ag.lineage_bits);
            w.u32(ag.gen);
            w.u8(ag.sex);
            w.f32(ag.age_years);
            w.u16(ag.x as u16);
            w.u16(ag.y as u16);
            w.f32(ag.fx);
            w.f32(ag.fy);
            w.u16(ag.home_x as u16);
            w.u16(ag.home_y as u16);
            w.bool(ag.has_home);
            w.f32(ag.satiety);
            w.f32(ag.hydration);
            w.f32(ag.warmth);
            w.f32(ag.energy);
            w.f32(ag.gut_tone);
            w.u16(ag.hunger_ticks);
            w.u16(ag.thirst_ticks);
            w.u16(ag.cold_ticks);
            w.u16(ag.grief_ticks);
            w.u8(ag.health_state);
            w.u16(ag.disease_ticks);
            w.f32(ag.immunity_base);
            w.f32(ag.acquired_immunity);
            w.u16(ag.pregnant_ticks);
            w.u16(ag.postpartum_ticks);
            w.u8(ag.carry_wood);
            w.u8(ag.carry_herb);
            w.f32(ag.carry_food);
            w.u8(ag.last_meal_kind);
            w.u8(ag.state);
            w.f32(ag.dialect);
            w.f32(ag.crowd_pref);
            w.f32(ag.bravery);
            w.u8(ag.dir_hint);
            w.f32(ag.dir_x);
            w.f32(ag.walk_phase);
            w.u32(ag.boarding_raft_id);
        }

        // Wildlife
        let wc = self.wildlife.len().min(MAX_WILDLIFE);
        w.u16(wc as u16);
        for wl in self.wildlife.iter().take(wc) {
            w.u8(wl.island_id);
            w.u8(wl.kind);
            w.u16(wl.x as u16);
            w.u16(wl.y as u16);
            w.f32(wl.fx);
            w.f32(wl.fy);
            w.f32(wl.energy);
            w.f32(wl.heading);
            w.f32(wl.phase);
            w.u16(wl.repro_ticks);
        }

        // Birds
        let bc = self.birds.len().min(MAX_BIRDS);
        w.u16(bc as u16);
        for b in self.birds.iter().take(bc) {
            w.u8(b.island_id);
            w.u8(b.target_island);
            w.f32(b.fx);
            w.f32(b.fy);
            w.f32(b.altitude);
            w.f32(b.heading);
            w.f32(b.speed);
            w.f32(b.phase);
            w.u16(b.retarget_ticks);
        }

        // Rafts
        let rc = self.rafts.len().min(MAX_RAFTS);
        w.u16(rc as u16);
        for rf in self.rafts.iter().take(rc) {
            w.u32(rf.id);
            w.u8(rf.origin_island);
            w.u8(rf.target_island);
            w.f32(rf.fx);
            w.f32(rf.fy);
            w.f32(rf.target_x);
            w.f32(rf.target_y);
            w.f32(rf.heading);
            w.f32(rf.progress);
            w.f32(rf.speed);
            w.f32(rf.hp);
            w.f32(rf.sail_hue);
            w.f32(rf.wake_phase);
            w.u32(rf.crew_ids[0]);
            w.u32(rf.crew_ids[1]);
            w.u32(rf.crew_ids[2]);
            w.u8(rf.crew_count);
        }

        // Chronicle
        let cc = self.chronicle.len().min(MAX_CHRONICLE);
        w.u16(cc as u16);
        for ch in self.chronicle.iter().take(cc) {
            w.u32(ch.seq);
            w.u32(ch.year);
            w.u8(ch.island_id);
            w.u8(ch.kind);
            w.u32(ch.actor_id);
            w.u32(ch.actor_name_seed);
            w.f32(ch.actor_age);
            w.u32(ch.extra);
        }

        let ptr = buf.as_ptr();
        let len = buf.len();
        self.save_buf = buf;
        (ptr, len)
    }

    pub fn decode_state(bytes: &[u8]) -> Option<DriftWorld> {
        let mut r = BinReader { data: bytes, pos: 0 };
        if r.take(4)? != MAGIC {
            return None;
        }
        if r.u16()? != FORMAT_VER {
            return None;
        }
        let seed = r.u32()?;
        let n = r.u16()? as usize;
        if !(64..=224).contains(&n) {
            return None;
        }

        let mut world = DriftWorld::new(seed, n);
        world.env_rng = Mulberry32::from_state(r.u32()?);
        world.agent_rng = Mulberry32::from_state(r.u32()?);
        world.evo_rng = Mulberry32::from_state(r.u32()?);

        if !world.srp.read_state(r.data, &mut r.pos) {
            return None;
        }
        if !world.guard.read_state(r.data, &mut r.pos) {
            return None;
        }

        world.tick = r.u64()?;
        world.ticks_per_season = r.u64()?.max(1);
        world.season = r.u32()?;
        world.year = r.u32()?;
        world.day_of_year = r.u32()?;
        world.day_seconds = r.f64()?;
        world.realtime_macro_accum = r.f64()?;
        world.weather_kind = r.u8()?;
        world.weather_intensity = r.f32()?;
        world.weather_timer = r.u32()?;
        world.humidity = r.f64()?;
        world.disaster = if r.bool()? {
            Some(Disaster {
                kind: r.u8()?,
                island_id: r.u8()?,
                ticks_left: r.u32()?,
                total_ticks: r.u32()?,
            })
        } else {
            None
        };
        world.disaster_cooldown = r.u32()?;

        world.next_agent_id = r.u32()?;
        world.next_raft_id = r.u32()?;
        world.chronicle_seq = r.u32()?;
        world.total_births = r.u32()?;
        world.total_deaths = r.u32()?;
        world.total_graves = r.u32()?;
        world.total_voyages = r.u32()?;
        world.total_first_contacts = r.u32()?;
        world.total_recolonizations = r.u32()?;
        world.all_extinct = r.bool()?;
        world.epilogue_year = r.u32()?;
        world.last_survivor_name_seed = r.u32()?;
        world.last_survivor_age = r.f32()?;
        world.last_survivor_island = r.u8()?;
        world.pebble_budget = r.u32()?;
        world.pebble_max = r.u32()?;
        world.pebble_recharge_ticks = r.u32()?;

        world.focused_agent_id = r.u32()?;
        world.focus_gen_hops = r.u32()?;
        world.focus_events = r.u32()?;
        world.focus_vortex_ttl = r.f32()?;
        world.focus_bias_scent = r.f32()?;
        world.focus_bias_fear = r.f32()?;
        world.focus_ancestor_cause = r.u8()?;
        world.focus_ancestor_name_seed = r.u32()?;
        world.focus_pick_nonce = r.u32()?;
        world.focus_last_x = (r.u16()? as usize).min(n - 1);
        world.focus_last_y = (r.u16()? as usize).min(n - 1);

        let ic = r.u8()? as usize;
        if ic != world.island_count {
            return None;
        }
        for i in 0..ic {
            let isl = &mut world.islands[i];
            isl.pop = r.u32()?;
            isl.peak_pop = r.u32()?;
            isl.fires_lit = r.u32()?;
            isl.huts = r.u32()?;
            isl.prey = r.u32()?;
            isl.beasts = r.u32()?;
            let flags = r.u8()?;
            isl.extinct_logged = (flags & 1) != 0;
            isl.first_fire_logged = (flags & 2) != 0;
            isl.first_birth_logged = (flags & 4) != 0;
            isl.first_hut_logged = (flags & 8) != 0;
            isl.prey_extinct_logged = (flags & 16) != 0;
            isl.foreign_wreck_logged = (flags & 32) != 0;
            isl.had_prey = (flags & 64) != 0;
            isl.max_gen = r.u32()?;
            isl.last_survivor_name_seed = r.u32()?;
            isl.last_survivor_age = r.f32()?;
            isl.contacts_mask = r.u8()?;
            isl.raft_cooldown = r.u16()?;
            isl.voyages_launched = r.u32()?;
        }

        for ci in 0..world.cells {
            if world.island_map[ci] >= 0 {
                world.freshwater[ci] = r.unit_u8()?;
                world.fruit[ci] = r.unit_u8()?;
                world.timber[ci] = r.unit_u8()?;
                world.herb[ci] = r.unit_u8()?;
                world.scar[ci] = r.unit_u8()?;
                world.soil_expose[ci] = r.unit_u8()?;
                world.spring_boost[ci] = r.unit_u8()?;
            } else if world.elev[ci] >= 0.03 {
                world.fish[ci] = r.unit_u8()?;
            }
        }

        let sc = r.u16()? as usize;
        if sc > MAX_STRUCTS { return None; }
        world.structs.clear();
        for _ in 0..sc {
            world.structs.push(DriftStruct {
                x: (r.u16()? as usize).min(n - 1),
                y: (r.u16()? as usize).min(n - 1),
                island_id: r.u8()?,
                kind: r.u8()?,
                fuel_or_hp: r.f32()?,
                max_val: r.f32()?,
                extra: r.u32()?,
                age_years: r.f32()?,
                owner_seed: r.u32()?,
                owner_meta: r.u8()?,
                built_year: r.u32()?,
                owner_age: r.f32()?,
            });
        }

        let fc = r.u16()? as usize;
        if fc > MAX_FLOTSAM { return None; }
        world.flotsam.clear();
        for _ in 0..fc {
            world.flotsam.push(Flotsam {
                x: (r.u16()? as usize).min(n - 1),
                y: (r.u16()? as usize).min(n - 1),
                island_id: r.u8()?,
                kind: r.u8()?,
                ttl: r.u32()?,
            });
        }

        let ac = r.u16()? as usize;
        if ac > MAX_POP { return None; }
        world.agents.clear();
        for _ in 0..ac {
            world.agents.push(Castaway {
                id: r.u32()?,
                name_seed: r.u32()?,
                island_id: r.u8()?,
                parent_id: r.u32()?,
                partner_id: r.u32()?,
                cohabit_target_id: r.u32()?,
                cohabit_score: r.f32()?,
                lineage_bits: r.u32()?,
                gen: r.u32()?,
                sex: r.u8()?,
                age_years: r.f32()?,
                x: (r.u16()? as usize).min(n - 1),
                y: (r.u16()? as usize).min(n - 1),
                fx: r.f32()?,
                fy: r.f32()?,
                home_x: (r.u16()? as usize).min(n - 1),
                home_y: (r.u16()? as usize).min(n - 1),
                has_home: r.bool()?,
                satiety: r.f32()?,
                hydration: r.f32()?,
                warmth: r.f32()?,
                energy: r.f32()?,
                gut_tone: r.f32()?,
                hunger_ticks: r.u16()?,
                thirst_ticks: r.u16()?,
                cold_ticks: r.u16()?,
                grief_ticks: r.u16()?,
                health_state: r.u8()?,
                disease_ticks: r.u16()?,
                immunity_base: r.f32()?,
                acquired_immunity: r.f32()?,
                pregnant_ticks: r.u16()?,
                postpartum_ticks: r.u16()?,
                carry_wood: r.u8()?,
                carry_herb: r.u8()?,
                carry_food: r.f32()?,
                last_meal_kind: r.u8()?,
                state: r.u8()?,
                dialect: r.f32()?,
                crowd_pref: r.f32()?,
                bravery: r.f32()?,
                dir_hint: r.u8()?,
                dir_x: r.f32()?,
                walk_phase: r.f32()?,
                boarding_raft_id: r.u32()?,
            });
        }

        let wc = r.u16()? as usize;
        if wc > MAX_WILDLIFE { return None; }
        world.wildlife.clear();
        for _ in 0..wc {
            world.wildlife.push(Wildlife {
                island_id: r.u8()?,
                kind: r.u8()?,
                x: (r.u16()? as usize).min(n - 1),
                y: (r.u16()? as usize).min(n - 1),
                fx: r.f32()?,
                fy: r.f32()?,
                energy: r.f32()?,
                heading: r.f32()?,
                phase: r.f32()?,
                repro_ticks: r.u16()?,
            });
        }

        let bc = r.u16()? as usize;
        if bc > MAX_BIRDS { return None; }
        world.birds.clear();
        for _ in 0..bc {
            world.birds.push(Bird {
                island_id: r.u8()?,
                target_island: r.u8()?,
                fx: r.f32()?,
                fy: r.f32()?,
                altitude: r.f32()?,
                heading: r.f32()?,
                speed: r.f32()?,
                phase: r.f32()?,
                retarget_ticks: r.u16()?,
            });
        }

        let rc = r.u16()? as usize;
        if rc > MAX_RAFTS { return None; }
        world.rafts.clear();
        for _ in 0..rc {
            world.rafts.push(Raft {
                id: r.u32()?,
                origin_island: r.u8()?,
                target_island: r.u8()?,
                fx: r.f32()?,
                fy: r.f32()?,
                target_x: r.f32()?,
                target_y: r.f32()?,
                heading: r.f32()?,
                progress: r.f32()?,
                speed: r.f32()?,
                hp: r.f32()?,
                sail_hue: r.f32()?,
                wake_phase: r.f32()?,
                crew_ids: [r.u32()?, r.u32()?, r.u32()?],
                crew_count: r.u8()?,
            });
        }

        let cc = r.u16()? as usize;
        if cc > MAX_CHRONICLE { return None; }
        world.chronicle.clear();
        for _ in 0..cc {
            world.chronicle.push(ChronicleEntry {
                seq: r.u32()?,
                year: r.u32()?,
                island_id: r.u8()?,
                kind: r.u8()?,
                actor_id: r.u32()?,
                actor_name_seed: r.u32()?,
                actor_age: r.f32()?,
                extra: r.u32()?,
            });
        }

        world.recount_islands();
        world.sync_render_buffers();
        Some(world)
    }
}
