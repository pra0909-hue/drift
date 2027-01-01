use super::*;

impl DriftWorld {
    /// Minimal non-sovereign user intervention (Markspace P40/P42 guarded):
    /// tool_id: 1 = 漂流物 (driftwood/seed flotsam), 2 = 湧き水 (freshwater boost), 3 = 海風 (cool/gentle wind).
    pub fn apply_minimal_intervention(&mut self, tx: usize, ty: usize, tool_id: u32) -> InterventionError {
        let in_catastrophe = self.disaster.is_some();
        let in_bounds = tx < self.n && ty < self.n;
        let err = self.guard.authorize_intervention(in_catastrophe, self.pebble_budget, in_bounds, tool_id);
        if err != InterventionError::Ok {
            return err;
        }

        let n = self.n;
        // Find nearest island for sea-dropped flotsam/wind
        let mut target_isl: Option<u8> = None;
        let mut best_d = f32::MAX;
        for i in 0..self.island_count {
            let isl = &self.islands[i];
            let d = (((tx as f32 - isl.cx).powi(2)) + ((ty as f32 - isl.cy).powi(2))).sqrt();
            if d < best_d {
                best_d = d;
                target_isl = Some(i as u8);
            }
        }
        let Some(isl_id) = target_isl else {
            return InterventionError::BudgetOrBounds;
        };

        self.pebble_budget -= 1;

        match tool_id {
            1 => {
                // 漂流物を寄せる: drop driftwood/cloth/seed onto closest beach tile of that island
                let mut bx = tx;
                let mut by = ty;
                let mut found = false;
                let mut best_bd = 99999isize;
                for r in 0..24isize {
                    for dy in -r..=r {
                        for dx in -r..=r {
                            let x = (tx as isize + dx).clamp(1, n as isize - 2) as usize;
                            let y = (ty as isize + dy).clamp(1, n as isize - 2) as usize;
                            let ci = y * n + x;
                            if self.island_map[ci] == isl_id as i8 && self.elev[ci] >= 0.14 && self.elev[ci] < 0.34 {
                                let d2 = dx * dx + dy * dy;
                                if d2 < best_bd {
                                    best_bd = d2;
                                    bx = x;
                                    by = y;
                                    found = true;
                                }
                            }
                        }
                    }
                    if found {
                        break;
                    }
                }
                if self.flotsam.len() >= MAX_FLOTSAM {
                    self.flotsam.remove(0);
                }
                let kind = 1 + (self.env_rng.next_u32() % 3) as u8; // driftwood / cloth / seed
                self.flotsam.push(Flotsam {
                    x: bx,
                    y: by,
                    island_id: isl_id,
                    kind,
                    ttl: 480,
                });
            }
            2 => {
                // 湧き水を少し潤す: gentle localized freshwater boost around (tx, ty)
                for dy in -6isize..=6 {
                    for dx in -6isize..=6 {
                        let x = (tx as isize + dx).clamp(0, n as isize - 1) as usize;
                        let y = (ty as isize + dy).clamp(0, n as isize - 1) as usize;
                        let ci = y * n + x;
                        if self.island_map[ci] >= 0 {
                            let d = ((dx * dx + dy * dy) as f32).sqrt();
                            if d <= 6.2 {
                                let falloff = (1.0 - d / 6.2).max(0.0);
                                self.spring_boost[ci] = (self.spring_boost[ci] + 0.42 * falloff).min(0.65);
                                self.freshwater[ci] = (self.freshwater[ci] + 0.25 * falloff).min(1.0);
                                self.herb[ci] = (self.herb[ci] + 0.12 * falloff).min(0.95);
                            }
                        }
                    }
                }
            }
            3 => {
                // 海風を通す: clear fog/heat stress and mildly restore warmth comfort & weather
                if self.weather_kind == 1 || self.weather_kind == 2 {
                    self.weather_kind = 0;
                    self.weather_intensity = 0.15;
                }
                for ag in &mut self.agents {
                    if ag.island_id == isl_id {
                        ag.energy = (ag.energy + 0.16).min(1.0);
                        ag.gut_tone = (ag.gut_tone + 0.14).clamp(-1.0, 1.0);
                    }
                }
            }
            _ => {}
        }

        self.recount_islands();
        self.sync_render_buffers();
        InterventionError::Ok
    }

    pub fn focus_by_id(&mut self, id: u32) -> bool {
        if let Some(ag) = self.agents.iter().find(|a| a.id == id) {
            self.focused_agent_id = ag.id;
            self.focus_gen_hops = 0;
            self.focus_events = 0;
            self.focus_vortex_ttl = 0.0;
            self.focus_bias_scent = 0.0;
            self.focus_bias_fear = 0.0;
            self.focus_ancestor_cause = 0;
            self.focus_ancestor_name_seed = 0;
            self.focus_last_x = ag.x;
            self.focus_last_y = ag.y;
            self.sync_render_buffers();
            true
        } else {
            false
        }
    }

    pub fn focus_island_representative(&mut self, island_id: u8) -> u32 {
        if let Some(ag) = self
            .agents
            .iter()
            .filter(|a| a.island_id == island_id)
            .max_by_key(|a| (a.pregnant_ticks > 0) as u32 * 4 + (a.partner_id != 0) as u32 * 2 + (a.stage() == 3) as u32)
        {
            let id = ag.id;
            self.focus_by_id(id);
            id
        } else {
            0
        }
    }

    pub fn focus_nearest(&mut self, fx: f32, fy: f32, max_dist: f32) -> u32 {
        let mut best_id = 0u32;
        let mut best_d = max_dist;
        for ag in &self.agents {
            let d = ((ag.fx - fx).powi(2) + (ag.fy - fy).powi(2)).sqrt();
            if d < best_d {
                best_d = d;
                best_id = ag.id;
            }
        }
        if best_id != 0 {
            self.focus_by_id(best_id);
        }
        best_id
    }

    pub fn focus_pick_interesting(&mut self) -> u32 {
        if self.agents.is_empty() {
            self.focused_agent_id = 0;
            return 0;
        }
        self.focus_pick_nonce = self.focus_pick_nonce.wrapping_add(1);
        let mut ranked: Vec<(u32, i32)> = self
            .agents
            .iter()
            .map(|a| {
                let mut sc = 10i32;
                if a.pregnant_ticks > 0 { sc += 45; }
                if a.health_state == 2 { sc += 32; }
                if a.grief_ticks > 0 { sc += 28; }
                if a.partner_id != 0 { sc += 16; }
                if a.stage() == 0 || a.stage() == 1 { sc += 18; }
                if a.age_years >= 52.0 { sc += 14; }
                if a.id == self.focused_agent_id { sc -= 20; }
                (a.id, sc)
            })
            .collect();
        ranked.sort_by(|a, b| b.1.cmp(&a.1));
        let top_k = ranked.len().min(5);
        let chosen = ranked[(self.focus_pick_nonce as usize) % top_k].0;
        self.focus_by_id(chosen);
        chosen
    }

    pub fn focus_clear(&mut self) {
        self.focused_agent_id = 0;
        self.focus_events = 0;
        self.focus_vortex_ttl = 0.0;
        self.focus_bias_scent = 0.0;
        self.focus_bias_fear = 0.0;
        self.sync_render_buffers();
    }

    pub fn focus_receive_voice(&mut self, sentiment: f32) {
        if self.focused_agent_id == 0 {
            return;
        }
        let s = sentiment.clamp(-1.0, 1.0);
        // Transient ~27s voice vortex (evaporates cleanly in step_realtime!)
        self.focus_vortex_ttl = 27.0;
        self.focus_events |= FEV_HEARD_VOICE;
        if s >= 0.0 {
            self.focus_bias_scent = (self.focus_bias_scent + 0.35 + s * 0.45).min(1.0);
        } else {
            self.focus_bias_fear = (self.focus_bias_fear + 0.35 + (-s) * 0.45).min(1.0);
        }
        if let Some(ag) = self.agents.iter_mut().find(|a| a.id == self.focused_agent_id) {
            ag.gut_tone = (ag.gut_tone + s * 0.18).clamp(-1.0, 1.0);
        }
        self.sync_render_buffers();
    }

    pub fn focus_clear_events(&mut self) {
        self.focus_events = 0;
    }

    /// Real-time clock driver:
    /// `sim_seconds_per_macro_tick` = 1 year / 240 ticks = 131_400 s per macro tick (at 1x = real seconds!).
    pub fn step_realtime(&mut self, real_dt_sec: f64, speed_mult: f64) {
        let clamped_dt = real_dt_sec.clamp(0.0, 0.5);
        let mult = speed_mult.clamp(0.0, 200_000.0);

        // Always evaporate voice vortex in real time (even when macro paused)
        if self.focus_vortex_ttl > 0.0 {
            self.focus_vortex_ttl = (self.focus_vortex_ttl - clamped_dt as f32).max(0.0);
            if self.focus_vortex_ttl == 0.0 {
                self.focus_events |= FEV_VORTEX_EVAP;
            }
        }

        if mult <= 0.0 {
            self.sync_render_buffers();
            return;
        }

        let sim_dt = clamped_dt * mult;
        self.day_seconds += sim_dt;
        while self.day_seconds >= 86_400.0 {
            self.day_seconds -= 86_400.0;
            self.day_of_year += 1;
            if self.day_of_year > 365 {
                self.day_of_year = 1;
            }
        }

        let macro_step_sec = (365.0 * 86_400.0) / ((self.ticks_per_season * 4) as f64);
        self.realtime_macro_accum += sim_dt;
        let mut guard_steps = 0u32;
        while self.realtime_macro_accum >= macro_step_sec && guard_steps < 8 {
            self.realtime_macro_accum -= macro_step_sec;
            self.step_macro_preserve_clock();
            guard_steps += 1;
        }
        if guard_steps == 0 {
            // Keep smooth visual sway / vortex evaporation updated
            self.sync_render_buffers();
        } else {
            self.sync_render_buffers();
        }
    }
}
