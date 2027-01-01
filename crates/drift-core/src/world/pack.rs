use super::*;

impl DriftWorld {
    pub fn lookup_agent_pos(&mut self, id: u32) -> bool {
        if let Some(ag) = self.agents.iter().find(|a| a.id == id) {
            let wy = self.surface_height_at(ag.x, ag.y);
            self.agent_pos_scratch = [ag.fx, ag.fy, wy, 1.0];
            true
        } else {
            self.agent_pos_scratch = [0.0, 0.0, 0.0, 0.0];
            false
        }
    }

    /// Lightweight O(1) update for idle frames where no macro simulation tick fired.
    pub fn sync_clock_and_vortex(&mut self) {
        self.telemetry_packed[15] = self.night_factor();
        self.telemetry_packed[30] = self.day_of_year as f64;
        self.telemetry_packed[31] = self.day_seconds;
        self.focus_packed[31] = self.focus_events as f64;
        self.focus_packed[46] = self.focus_vortex_ttl as f64;
    }

    /// Lightweight per-frame position sync for smooth 60fps micro-motion (zero tile rebuild).
    pub fn sync_dynamic_positions(&mut self) {
        self.sync_clock_and_vortex();
        let a_count = self.agents.len().min(MAX_POP);
        for (i, ag) in self.agents.iter().take(a_count).enumerate() {
            let base = i * AGENT_STRIDE;
            self.agent_packed[base + 1] = ag.fx;
            self.agent_packed[base + 2] = ag.fy;
            self.agent_packed[base + 3] = if ag.boarding_raft_id != 0 {
                0.48
            } else {
                self.surface_height_at(ag.x, ag.y)
            };
            self.agent_packed[base + 12] = ag.walk_phase;
            self.agent_packed[base + 13] = ag.dir_x;
            if ag.id == self.focused_agent_id {
                self.focus_packed[5] = ag.fx as f64;
                self.focus_packed[6] = ag.fy as f64;
                self.focus_packed[7] = self.agent_packed[base + 3] as f64;
            }
        }
        let max_w = MAX_WILDLIFE + MAX_BIRDS;
        let mut wi_out = 0usize;
        for wl in &self.wildlife {
            if wi_out >= max_w { break; }
            let base = wi_out * WILDLIFE_STRIDE;
            self.wildlife_packed[base] = wl.fx;
            self.wildlife_packed[base + 1] = wl.fy;
            self.wildlife_packed[base + 5] = wl.phase;
            wi_out += 1;
        }
        for b in &self.birds {
            if wi_out >= max_w { break; }
            let base = wi_out * WILDLIFE_STRIDE;
            self.wildlife_packed[base] = b.fx;
            self.wildlife_packed[base + 1] = b.fy;
            self.wildlife_packed[base + 5] = b.phase;
            wi_out += 1;
        }
    }

    pub fn sync_render_buffers(&mut self) {
        let n = self.n;
        let total_pop = self.agents.len() as u32;
        let mut alive_islands = 0u32;
        let mut total_fires = 0u32;
        let mut total_huts = 0u32;
        let mut total_prey = 0u32;
        let mut total_beasts = 0u32;

        // Island summary buffer
        self.island_packed.fill(0.0);
        for i in 0..self.island_count {
            let isl = &self.islands[i];
            if isl.pop > 0 {
                alive_islands += 1;
            }
            total_fires += isl.fires_lit;
            total_huts += isl.huts;
            total_prey += isl.prey;
            total_beasts += isl.beasts;
            let base = i * ISLAND_STRIDE;
            self.island_packed[base] = if isl.valid { 1.0 } else { 0.0 };
            self.island_packed[base + 1] = isl.archetype as f64;
            self.island_packed[base + 2] = isl.cx as f64;
            self.island_packed[base + 3] = isl.cy as f64;
            self.island_packed[base + 4] = isl.radius as f64;
            self.island_packed[base + 5] = isl.land_tiles as f64;
            self.island_packed[base + 6] = isl.pop as f64;
            self.island_packed[base + 7] = isl.peak_pop as f64;
            self.island_packed[base + 8] = isl.fires_lit as f64;
            self.island_packed[base + 9] = isl.huts as f64;
            self.island_packed[base + 10] = isl.prey as f64;
            self.island_packed[base + 11] = isl.beasts as f64;
            self.island_packed[base + 12] = if isl.pop > 0 { 1.0 } else { 0.0 };
            self.island_packed[base + 13] = isl.dialect_origin as f64;
            self.island_packed[base + 14] = isl.max_gen as f64;
            self.island_packed[base + 15] = isl.name_seed as f64;
            self.island_packed[base + 16] = isl.contacts_mask as f64;
            self.island_packed[base + 17] = isl.voyages_launched as f64;
        }
        let total_born_ever = self.total_deaths + total_pop;

        // Telemetry buffer (length 36)
        let (d_active, d_kind, d_isl, d_prog) = if let Some(ref d) = self.disaster {
            let p = 1.0 - (d.ticks_left as f64) / (d.total_ticks.max(1) as f64);
            (1.0, d.kind as f64, d.island_id as f64, p)
        } else {
            (0.0, 0.0, -1.0, 0.0)
        };
        self.telemetry_packed = [
            self.year as f64,
            self.season as f64,
            total_pop as f64,
            alive_islands as f64,
            self.island_count as f64,
            total_fires as f64,
            total_huts as f64,
            self.total_graves as f64,
            self.total_births as f64,
            self.total_deaths as f64,
            total_prey as f64,
            total_beasts as f64,
            self.flotsam.len() as f64,
            self.weather_kind as f64,
            self.weather_intensity as f64,
            self.night_factor(),
            d_active,
            d_kind,
            d_isl,
            d_prog,
            self.guard.verdict as u32 as f64,
            self.guard.blocked_interventions as f64,
            self.pebble_budget as f64,
            self.srp.oov_count as f64,
            if self.all_extinct { 1.0 } else { 0.0 },
            self.epilogue_year as f64,
            self.last_survivor_name_seed as f64,
            self.last_survivor_age as f64,
            self.last_survivor_island as f64,
            total_born_ever as f64,
            self.day_of_year as f64,
            self.day_seconds,
            self.rafts.len() as f64,
            self.total_voyages as f64,
            self.total_first_contacts as f64,
            self.total_recolonizations as f64,
        ];

        // Tile buffer
        for ci in 0..self.cells {
            let base = ci * TILE_STRIDE;
            self.tile_packed[base] = self.elev[ci];
            self.tile_packed[base + 1] = self.island_map[ci] as f32;
            self.tile_packed[base + 2] = self.freshwater[ci];
            self.tile_packed[base + 3] = self.fruit[ci];
            self.tile_packed[base + 4] = self.timber[ci];
            self.tile_packed[base + 5] = self.herb[ci];
            self.tile_packed[base + 6] = self.fish[ci];
            self.tile_packed[base + 7] = self.scar[ci];
        }

        // Structures buffer (stride 12 with v0.3 legacy owner metadata)
        let s_count = self.structs.len().min(MAX_STRUCTS);
        self.struct_packed_count = s_count;
        for (i, st) in self.structs.iter().take(s_count).enumerate() {
            let base = i * STRUCT_STRIDE;
            self.struct_packed[base] = st.x as f32;
            self.struct_packed[base + 1] = st.y as f32;
            self.struct_packed[base + 2] = self.surface_height_at(st.x, st.y);
            self.struct_packed[base + 3] = st.kind as f32;
            self.struct_packed[base + 4] = st.fuel_or_hp;
            self.struct_packed[base + 5] = st.island_id as f32;
            self.struct_packed[base + 6] = st.extra as f32;
            self.struct_packed[base + 7] = st.age_years;
            self.struct_packed[base + 8] = st.owner_seed as f32;
            self.struct_packed[base + 9] = st.owner_meta as f32;
            self.struct_packed[base + 10] = st.built_year as f32;
            self.struct_packed[base + 11] = st.owner_age;
        }

        // Flotsam buffer
        let f_count = self.flotsam.len().min(MAX_FLOTSAM);
        self.flotsam_packed_count = f_count;
        for (i, fl) in self.flotsam.iter().take(f_count).enumerate() {
            let base = i * FLOTSAM_STRIDE;
            self.flotsam_packed[base] = fl.x as f32;
            self.flotsam_packed[base + 1] = fl.y as f32;
            self.flotsam_packed[base + 2] = self.surface_height_at(fl.x, fl.y);
            self.flotsam_packed[base + 3] = fl.kind as f32;
            self.flotsam_packed[base + 4] = fl.island_id as f32;
            self.flotsam_packed[base + 5] = fl.ttl as f32;
        }

        // Agents buffer (stride 16 with walk_phase, dir_x, carry_flags, gut_tone)
        let a_count = self.agents.len().min(MAX_POP);
        for (i, ag) in self.agents.iter().take(a_count).enumerate() {
            let base = i * AGENT_STRIDE;
            let carry_flags = (if ag.carry_wood > 0 { 1u32 } else { 0 })
                | (if ag.carry_herb > 0 { 2 } else { 0 })
                | (if ag.carry_food > 0.15 { 4 } else { 0 })
                | (if ag.age_years >= 50.0 { 8 } else { 0 })
                | (if ag.partner_id != 0 { 16 } else { 0 })
                | (if ag.dialect < 0.0 { 32 } else { 0 });
            self.agent_packed[base] = ag.id as f32;
            self.agent_packed[base + 1] = ag.fx;
            self.agent_packed[base + 2] = ag.fy;
            self.agent_packed[base + 3] = if ag.boarding_raft_id != 0 {
                0.48
            } else {
                self.surface_height_at(ag.x, ag.y)
            };
            self.agent_packed[base + 4] = ag.age_years;
            self.agent_packed[base + 5] = ag.sex as f32;
            self.agent_packed[base + 6] = ag.stage() as f32;
            self.agent_packed[base + 7] = ag.island_id as f32;
            self.agent_packed[base + 8] = ag.state as f32;
            self.agent_packed[base + 9] = ag.health_state as f32;
            self.agent_packed[base + 10] = (ag.pregnant_ticks as f32 / 180.0).clamp(0.0, 1.0);
            self.agent_packed[base + 11] = ag.name_seed as f32;
            self.agent_packed[base + 12] = ag.walk_phase;
            self.agent_packed[base + 13] = ag.dir_x;
            self.agent_packed[base + 14] = carry_flags as f32;
            self.agent_packed[base + 15] = ag.gut_tone;
        }

        // Rafts buffer
        let r_count = self.rafts.len().min(MAX_RAFTS);
        self.raft_packed_count = r_count;
        for (i, rf) in self.rafts.iter().take(r_count).enumerate() {
            let base = i * RAFT_STRIDE;
            self.raft_packed[base] = 1.0;
            self.raft_packed[base + 1] = rf.fx;
            self.raft_packed[base + 2] = rf.fy;
            self.raft_packed[base + 3] = rf.heading;
            self.raft_packed[base + 4] = rf.origin_island as f32;
            self.raft_packed[base + 5] = rf.target_island as f32;
            self.raft_packed[base + 6] = rf.crew_count as f32;
            self.raft_packed[base + 7] = rf.progress;
            self.raft_packed[base + 8] = rf.sail_hue;
            self.raft_packed[base + 9] = rf.wake_phase;
        }

        // Wildlife + Seabirds buffer
        let mut wi_out = 0usize;
        let max_w = MAX_WILDLIFE + MAX_BIRDS;
        for wl in &self.wildlife {
            if wi_out >= max_w {
                break;
            }
            let base = wi_out * WILDLIFE_STRIDE;
            self.wildlife_packed[base] = wl.fx;
            self.wildlife_packed[base + 1] = wl.fy;
            self.wildlife_packed[base + 2] = self.surface_height_at(wl.x, wl.y);
            self.wildlife_packed[base + 3] = wl.kind as f32;
            self.wildlife_packed[base + 4] = wl.island_id as f32;
            self.wildlife_packed[base + 5] = wl.phase;
            self.wildlife_packed[base + 6] = wl.heading;
            wi_out += 1;
        }
        for b in &self.birds {
            if wi_out >= max_w {
                break;
            }
            let base = wi_out * WILDLIFE_STRIDE;
            self.wildlife_packed[base] = b.fx;
            self.wildlife_packed[base + 1] = b.fy;
            self.wildlife_packed[base + 2] = b.altitude;
            self.wildlife_packed[base + 3] = 2.0; // bird
            self.wildlife_packed[base + 4] = b.island_id as f32;
            self.wildlife_packed[base + 5] = b.phase;
            self.wildlife_packed[base + 6] = b.heading;
            wi_out += 1;
        }
        self.wildlife_packed_count = wi_out;

        // Chronicle buffer (newest first)
        self.chronicle_packed.fill(0.0);
        for (i, ch) in self.chronicle.iter().rev().take(MAX_CHRONICLE).enumerate() {
            let base = i * CHRONICLE_STRIDE;
            self.chronicle_packed[base] = ch.seq as f64;
            self.chronicle_packed[base + 1] = ch.year as f64;
            self.chronicle_packed[base + 2] = ch.island_id as f64;
            self.chronicle_packed[base + 3] = ch.kind as f64;
            self.chronicle_packed[base + 4] = ch.actor_id as f64;
            self.chronicle_packed[base + 5] = ch.actor_name_seed as f64;
            self.chronicle_packed[base + 6] = ch.actor_age as f64;
            self.chronicle_packed[base + 7] = ch.extra as f64;
        }

        // Focus state buffer (length 56)
        self.focus_packed.fill(0.0);
        if let Some(ag) = self.agents.iter().find(|a| a.id == self.focused_agent_id) {
            let wy = if ag.boarding_raft_id != 0 {
                0.48
            } else {
                self.surface_height_at(ag.x, ag.y)
            };
            let ci = ag.y * n + ag.x;
            let iid = ag.island_id as usize;
            let isl = &self.islands[iid];

            let mut near_fire = 0.0;
            let mut near_hut = 0.0;
            let mut near_grave = 0.0;
            for st in &self.structs {
                if st.island_id == ag.island_id && st.x.abs_diff(ag.x) + st.y.abs_diff(ag.y) <= 4 {
                    if st.kind == 1 && st.extra != 0 { near_fire = 1.0; }
                    else if st.kind == 2 || st.kind == 3 || st.kind == 4 { near_hut = 1.0; }
                    else if st.kind == 5 { near_grave = 1.0; }
                }
            }
            let near_flotsam = if self.flotsam.iter().any(|f| f.island_id == ag.island_id && f.x.abs_diff(ag.x) + f.y.abs_diff(ag.y) <= 4) { 1.0 } else { 0.0 };
            let near_prey = if self.wildlife.iter().any(|w| w.island_id == ag.island_id && w.kind == 0 && w.x.abs_diff(ag.x) + w.y.abs_diff(ag.y) <= 5) { 1.0 } else { 0.0 };
            let near_beast = if self.wildlife.iter().any(|w| w.island_id == ag.island_id && w.kind == 1 && w.x.abs_diff(ag.x) + w.y.abs_diff(ag.y) <= 5) { 1.0 } else { 0.0 };
            let mut near_fish = 0.0;
            for oy in -2isize..=2 {
                for ox in -2isize..=2 {
                    let tx = (ag.x as isize + ox).clamp(0, n as isize - 1) as usize;
                    let ty = (ag.y as isize + oy).clamp(0, n as isize - 1) as usize;
                    let tci = ty * n + tx;
                    if self.elev[tci] < 0.14 && self.fish[tci] > 0.22 {
                        near_fish = 1.0;
                    }
                }
            }
            let near_people = self
                .agents
                .iter()
                .filter(|o| o.id != ag.id && o.island_id == ag.island_id && o.x.abs_diff(ag.x) + o.y.abs_diff(ag.y) <= 5)
                .count() as f64;

            let (p_ns, p_age, p_sex, p_fx, p_fy, p_wy, p_alive) = if ag.partner_id != 0 {
                if let Some(p) = self.agents.iter().find(|o| o.id == ag.partner_id) {
                    (
                        p.name_seed as f64,
                        p.age_years as f64,
                        p.sex as f64,
                        p.fx as f64,
                        p.fy as f64,
                        self.surface_height_at(p.x, p.y) as f64,
                        1.0,
                    )
                } else {
                    (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
                }
            } else {
                (0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)
            };

            self.focus_packed = [
                1.0,
                ag.id as f64,
                ag.name_seed as f64,
                ag.island_id as f64,
                isl.archetype as f64,
                ag.fx as f64,
                ag.fy as f64,
                wy as f64,
                ag.age_years as f64,
                ag.sex as f64,
                ag.stage() as f64,
                ag.gen as f64,
                self.focus_gen_hops as f64,
                ag.energy as f64,
                ag.satiety as f64,
                ag.hydration as f64,
                ag.warmth as f64,
                ag.gut_tone as f64,
                ag.state as f64,
                ag.health_state as f64,
                (ag.pregnant_ticks as f64 / 180.0).clamp(0.0, 1.0),
                ag.partner_id as f64,
                p_ns,
                p_age,
                p_sex,
                p_fx,
                p_fy,
                p_wy,
                p_alive,
                ag.parent_id as f64,
                ag.dialect as f64,
                self.focus_events as f64,
                near_fire,
                if self.freshwater[ci] >= 0.34 { 1.0 } else { 0.0 },
                near_hut,
                if self.fruit[ci] > 0.18 { 1.0 } else { 0.0 },
                if self.timber[ci] > 0.22 { 1.0 } else { 0.0 },
                if self.herb[ci] > 0.22 { 1.0 } else { 0.0 },
                near_fish,
                near_flotsam,
                near_grave,
                near_prey,
                near_beast,
                near_people,
                self.scar[ci] as f64,
                self.elev[ci] as f64,
                self.focus_vortex_ttl as f64,
                self.focus_bias_scent as f64,
                self.focus_bias_fear as f64,
                ag.grief_ticks as f64,
                ag.last_meal_kind as f64,
                isl.pop as f64,
                isl.fires_lit as f64,
                isl.huts as f64,
                self.focus_ancestor_cause as f64,
                self.focus_ancestor_name_seed as f64,
            ];
        } else {
            self.focused_agent_id = 0;
            self.focus_packed[54] = self.focus_ancestor_cause as f64;
            self.focus_packed[55] = self.focus_ancestor_name_seed as f64;
        }

        self.sync_overheard_pair();
    }

    /// Selects a natural pair of nearby castaways for ambient/direct overheard speech.
    /// When a resident is focused and has a neighbor on the same island within d<=5,
    /// the focused resident is ALWAYS normalized into slot A.
    fn sync_overheard_pair(&mut self) {
        self.overheard_packed.fill(0.0);
        if self.agents.len() < 2 {
            return;
        }

        let mut pair: Option<(usize, usize, u8)> = None;
        if let Some(fi) = self.agents.iter().position(|a| a.id == self.focused_agent_id) {
            let fa = &self.agents[fi];
            let mut best_d = 999usize;
            let mut best_j = None;
            let mut best_rel = 0u8;
            for (j, o) in self.agents.iter().enumerate() {
                if j == fi || o.island_id != fa.island_id {
                    continue;
                }
                let d = o.x.abs_diff(fa.x) + o.y.abs_diff(fa.y);
                if d <= 5 {
                    let rel = if o.id == fa.partner_id || fa.id == o.partner_id {
                        2 // cohabiting partner
                    } else if o.parent_id == fa.id || fa.parent_id == o.id {
                        1 // parent / child
                    } else {
                        0 // islander
                    };
                    if d < best_d || (d == best_d && rel > best_rel) {
                        best_d = d;
                        best_j = Some(j);
                        best_rel = rel;
                    }
                }
            }
            if let Some(j) = best_j {
                pair = Some((fi, j, best_rel));
            }
        }

        if pair.is_none() {
            let start = (self.tick as usize * 7) % self.agents.len();
            'outer: for step in 0..self.agents.len().min(16) {
                let i = (start + step) % self.agents.len();
                let a = &self.agents[i];
                for j in (i + 1)..self.agents.len() {
                    let b = &self.agents[j];
                    if a.island_id == b.island_id && a.x.abs_diff(b.x) + a.y.abs_diff(b.y) <= 4 {
                        let rel = if b.id == a.partner_id {
                            2
                        } else if b.parent_id == a.id || a.parent_id == b.id {
                            1
                        } else {
                            0
                        };
                        pair = Some((i, j, rel));
                        break 'outer;
                    }
                }
            }
        }

        let Some((ai, bi, rel)) = pair else {
            return;
        };
        let a = &self.agents[ai];
        let b = &self.agents[bi];
        let near_fire = self.structs.iter().any(|s| {
            s.island_id == a.island_id && s.kind == 1 && s.extra != 0 && s.x.abs_diff(a.x) + s.y.abs_diff(a.y) <= 4
        });
        let near_grave = self.structs.iter().any(|s| {
            s.island_id == a.island_id && s.kind == 5 && s.x.abs_diff(a.x) + s.y.abs_diff(a.y) <= 3
        });
        let near_flot = self.flotsam.iter().any(|f| {
            f.island_id == a.island_id && f.x.abs_diff(a.x) + f.y.abs_diff(a.y) <= 4
        });

        let (topic, urgent) = if self.disaster.as_ref().map(|d| d.island_id == a.island_id).unwrap_or(false) {
            (10u8, 1u8) // disaster
        } else if a.health_state == 2 || b.health_state == 2 {
            (9u8, 1u8) // fever
        } else if a.pregnant_ticks > 0 || b.pregnant_ticks > 0 {
            (7u8, 0u8) // pregnancy / expectation
        } else if a.grief_ticks > 0 || b.grief_ticks > 0 || near_grave {
            (8u8, 0u8) // grief / grave
        } else if near_flot {
            (6u8, 0u8) // flotsam
        } else if a.hydration < 0.45 || b.hydration < 0.45 {
            (4u8, 1u8) // thirst
        } else if a.satiety < 0.46 || b.satiety < 0.46 {
            (3u8, 1u8) // hunger
        } else if a.warmth < 0.42 || b.warmth < 0.42 {
            (2u8, 1u8) // cold
        } else if near_fire {
            (1u8, 0u8) // hearth warmth
        } else if rel == 1 {
            (11u8, 0u8) // parent-child talk
        } else if self.weather_kind == 2 || self.weather_kind == 3 || self.weather_kind == 4 {
            (5u8, 0u8) // weather
        } else {
            (12u8, 0u8) // quiet shore / island life
        };

        self.overheard_packed = [
            1.0,
            topic as f64,
            urgent as f64,
            a.id as f64,
            a.name_seed as f64,
            a.fx as f64,
            a.fy as f64,
            self.surface_height_at(a.x, a.y) as f64,
            a.age_years as f64,
            a.sex as f64,
            a.stage() as f64,
            a.health_state as f64,
            b.id as f64,
            b.name_seed as f64,
            b.fx as f64,
            b.fy as f64,
            self.surface_height_at(b.x, b.y) as f64,
            b.age_years as f64,
            b.sex as f64,
            b.stage() as f64,
            b.health_state as f64,
            rel as f64,
            a.island_id as f64,
            self.weather_kind as f64,
        ];
    }
}
