use super::*;
use crate::rng::ou_step;

impl DriftWorld {
    pub(super) fn step_weather_and_disaster(&mut self) {
        let season_hum = match self.season {
            1 => 0.68,
            2 => 0.62,
            3 => 0.48,
            _ => 0.42,
        };
        self.humidity = ou_step(self.humidity, season_hum, 0.07, 0.05, 0.25, &mut self.env_rng).clamp(0.10, 0.96);

        if self.weather_timer > 0 {
            self.weather_timer -= 1;
        } else {
            let r = self.env_rng.next_f64();
            self.weather_kind = match self.season {
                1 => if r < 0.36 { 2 } else if r < 0.50 { 3 } else if r < 0.66 { 1 } else { 0 },
                2 => if r < 0.24 { 1 } else if r < 0.38 { 2 } else if r < 0.46 { 3 } else { 0 },
                3 => if r < 0.16 { 2 } else if r < 0.28 { 1 } else if r < 0.42 { 4 } else { 0 },
                _ => if r < 0.42 { 4 } else if r < 0.58 { 3 } else if r < 0.72 { 2 } else { 0 },
            };
            self.weather_intensity = match self.weather_kind {
                0 => self.env_rng.range_f64(0.05, 0.25) as f32,
                1 => self.env_rng.range_f64(0.35, 0.72) as f32,
                2 => self.env_rng.range_f64(0.45, 0.85) as f32,
                3 => self.env_rng.range_f64(0.70, 1.00) as f32,
                _ => self.env_rng.range_f64(0.40, 0.82) as f32,
            };
            self.weather_timer = self.env_rng.range_usize(18, 48) as u32;
        }

        // Handle active localized sovereign disaster (P40 intervention lock + SRP OOV isolation)
        if let Some(ref mut d) = self.disaster {
            let d_kind = d.kind;
            let d_isl = d.island_id;
            d.ticks_left = d.ticks_left.saturating_sub(1);
            let done = d.ticks_left == 0;

            if self.tick % 8 == 0 {
                // Impact structures and flora on the affected island
                for st in &mut self.structs {
                    if st.island_id != d_isl {
                        continue;
                    }
                    match (d_kind, st.kind) {
                        (1, 1) => {
                            // Typhoon drenches & can extinguish campfire
                            st.fuel_or_hp = (st.fuel_or_hp - 0.32).max(0.0);
                            if st.fuel_or_hp <= 0.01 {
                                st.extra = 0;
                            }
                        }
                        (1, 2) => {
                            // Bivouac vulnerable to typhoon gusts
                            st.fuel_or_hp = (st.fuel_or_hp - 0.28).max(0.0);
                        }
                        (1, 3) | (1, 4) => {
                            st.fuel_or_hp = (st.fuel_or_hp - 0.09).max(0.0);
                        }
                        (2, 1) => {
                            st.fuel_or_hp = (st.fuel_or_hp - 0.14).max(0.0);
                        }
                        (2, 2) | (2, 3) | (2, 4) => {
                            st.fuel_or_hp = (st.fuel_or_hp - 0.18).max(0.0);
                        }
                        _ => {}
                    }
                }
                self.structs.retain(|s| s.kind == 1 || s.kind == 5 || s.fuel_or_hp > 0.02);

                let n = self.n;
                for ci in 0..self.cells {
                    if self.island_map[ci] != d_isl as i8 {
                        continue;
                    }
                    if d_kind == 1 {
                        self.fruit[ci] *= 0.90;
                        self.timber[ci] *= 0.96;
                    } else if d_kind == 2 {
                        let ex = (ci % n) as f32 - self.islands[d_isl as usize].cx;
                        let ey = (ci / n) as f32 - self.islands[d_isl as usize].cy;
                        let dist = (ex * ex + ey * ey).sqrt();
                        if dist < self.islands[d_isl as usize].radius * 0.72 {
                            self.scar[ci] = (self.scar[ci] + 0.12).min(1.0);
                            self.fruit[ci] *= 0.85;
                            self.timber[ci] *= 0.88;
                        }
                    } else if d_kind == 3 {
                        self.freshwater[ci] = (self.freshwater[ci] - 0.06).max(0.08);
                        self.fruit[ci] *= 0.92;
                        self.herb[ci] *= 0.88;
                    }
                }
            }

            if done {
                self.disaster = None;
                self.disaster_cooldown = self.env_rng.range_usize(420, 840) as u32;
            }
            return;
        }

        if self.disaster_cooldown > 0 {
            self.disaster_cooldown -= 1;
        } else if self.year >= 4 && self.island_count > 0 && self.env_rng.next_f64() < 0.0045 {
            let isl_id = self.env_rng.range_usize(0, self.island_count) as u8;
            let arch = self.islands[isl_id as usize].archetype;
            let kind = if arch == 2 && self.env_rng.next_f64() < 0.55 {
                2 // Eruption on Volcanic island
            } else if self.season == 2 && self.env_rng.next_f64() < 0.45 {
                3 // Summer drought
            } else {
                1 // Typhoon
            };
            self.disaster = Some(Disaster {
                kind,
                island_id: isl_id,
                ticks_left: 36,
                total_ticks: 36,
            });
            // SRP v6.0 strict OOV isolation: skip_state = true
            let ep = (self.year as u64) * 4 + (self.season as u64);
            self.srp.record_event(ep, usize::MAX, true);
            self.push_chronicle(isl_id, 6, 0, 0, 0.0, kind as u32);
        }
    }

    pub(super) fn step_ecology(&mut self) {
        let rain_boost = if self.weather_kind == 2 || self.weather_kind == 3 {
            1.45_f32
        } else if self.weather_kind == 4 {
            0.55
        } else {
            1.0
        };
        let season_mul = match self.season {
            1 => 1.15_f32,
            2 => 1.25,
            3 => 1.05,
            _ => 0.48,
        };
        let fish_mul = match self.season {
            1 => 1.05_f32,
            2 => 1.15,
            3 => 1.10,
            _ => 0.65,
        };
        let n = self.n;
        let is_macro_flora = self.tick % 4 == 0;

        if is_macro_flora {
            for ci in 0..self.cells {
                let iid = self.island_map[ci];
                if self.spring_boost[ci] > 0.0 {
                    self.spring_boost[ci] = (self.spring_boost[ci] - 0.008).max(0.0);
                }
                if iid >= 0 {
                    let isl = &self.islands[iid as usize];
                    let e = self.elev[ci];
                    let sx = isl.spring_x as f32;
                    let sy = isl.spring_y as f32;
                    let d = (((ci % n) as f32 - sx).powi(2) + ((ci / n) as f32 - sy).powi(2)).sqrt();
                    let base_fw = (1.0 - d / (isl.radius * 0.92 + 2.0)).clamp(0.08, 1.0);
                    let target_fw = (base_fw * 0.88 + self.spring_boost[ci]).clamp(0.0, 1.0);
                    self.freshwater[ci] += (target_fw - self.freshwater[ci]) * (0.04 * rain_boost);

                    self.scar[ci] *= 0.985;
                    if self.timber[ci] < 0.14 && e >= 0.24 {
                        self.soil_expose[ci] = (self.soil_expose[ci] + 0.005).min(1.0);
                    } else {
                        self.soil_expose[ci] = (self.soil_expose[ci] - 0.006).max(0.0);
                    }
                    let soil_pen = 1.0 - self.soil_expose[ci] * 0.45 - self.scar[ci] * 0.55;
                    let fw = self.freshwater[ci];
                    if (0.15..0.60).contains(&e) {
                        let cap = (0.95 * isl.fertility_bias * (0.35 + 0.65 * fw) * soil_pen.max(0.20)).clamp(0.0, 1.0);
                        let rate = 0.010 * season_mul * rain_boost * isl.fertility_bias;
                        if self.fruit[ci] < cap {
                            self.fruit[ci] = (self.fruit[ci] + rate * (cap - self.fruit[ci])).min(cap);
                        }
                    }
                    if e >= 0.22 && (isl.archetype != 2 || e < 0.82) {
                        let cap = (0.95 * isl.wood_bias * (0.35 + 0.65 * fw)).clamp(0.0, 1.0);
                        if self.timber[ci] < cap {
                            self.timber[ci] = (self.timber[ci] + 0.0055 * season_mul * rain_boost * (cap - self.timber[ci])).min(cap);
                        }
                    }
                    if fw > 0.30 && e >= 0.18 {
                        let cap = (0.85 * isl.fertility_bias * fw * soil_pen.max(0.28)).clamp(0.0, 0.95);
                        if self.herb[ci] < cap {
                            self.herb[ci] = (self.herb[ci] + 0.008 * season_mul * rain_boost * (cap - self.herb[ci])).min(cap);
                        }
                    }
                } else if self.elev[ci] >= 0.03 {
                    let cap = (0.90 * fish_mul).min(1.0);
                    if self.fish[ci] < cap {
                        self.fish[ci] = (self.fish[ci] + 0.014 * (cap - self.fish[ci])).min(cap);
                    }
                }
            }
        }

        // Campfire fuel burn & hut gentle weathering
        let wet_drain = if self.weather_kind == 3 { 2.4 } else if self.weather_kind == 2 { 1.45 } else { 1.0 };
        for st in &mut self.structs {
            st.age_years += 1.0 / ((self.ticks_per_season * 4) as f32);
            match st.kind {
                1 => {
                    if st.extra != 0 {
                        st.fuel_or_hp = (st.fuel_or_hp - 0.0042 * wet_drain).max(0.0);
                        if st.fuel_or_hp <= 0.01 {
                            st.extra = 0; // Fire went out!
                        }
                    }
                }
                2 => {
                    st.fuel_or_hp = (st.fuel_or_hp - 0.00055 * wet_drain).max(0.0);
                }
                3 => {
                    st.fuel_or_hp = (st.fuel_or_hp - 0.00020 * wet_drain).max(0.0);
                }
                4 => {
                    st.fuel_or_hp = (st.fuel_or_hp - 0.00014 * wet_drain).max(0.0);
                }
                _ => {}
            }
        }
        self.structs.retain(|s| s.kind == 1 || s.kind == 5 || s.fuel_or_hp > 0.02);

        // Occasional beach flotsam wash-up
        for fl in &mut self.flotsam {
            fl.ttl = fl.ttl.saturating_sub(1);
        }
        self.flotsam.retain(|f| f.ttl > 0);
        let flot_prob = if self.weather_kind == 3 { 0.10 } else if self.weather_kind == 2 { 0.05 } else { 0.025 };
        if self.flotsam.len() < MAX_FLOTSAM && self.island_count > 0 && self.env_rng.next_f64() < flot_prob {
            let isl_id = self.env_rng.range_usize(0, self.island_count) as u8;
            let isl = &self.islands[isl_id as usize];
            let ang = self.env_rng.next_f64() * core::f64::consts::TAU;
            for step in 0..14 {
                let rr = isl.radius * (0.65 + (step as f32) * 0.032);
                let tx = (isl.cx + (ang.cos() as f32) * rr).round().clamp(1.0, (n - 2) as f32) as usize;
                let ty = (isl.cy + (ang.sin() as f32) * rr).round().clamp(1.0, (n - 2) as f32) as usize;
                let ci = ty * n + tx;
                if self.island_map[ci] == isl_id as i8 && self.elev[ci] >= 0.14 && self.elev[ci] < 0.28 {
                    let kr = self.env_rng.next_f64();
                    let kind = if kr < 0.45 {
                        1 // driftwood
                    } else if kr < 0.72 {
                        2 // cloth / jar
                    } else if kr < 0.90 {
                        3 // foreign seed
                    } else {
                        4 // foreign wreckage hint!
                    };
                    self.flotsam.push(Flotsam {
                        x: tx,
                        y: ty,
                        island_id: isl_id,
                        kind,
                        ttl: 420,
                    });
                    if kind == 4 && !self.islands[isl_id as usize].foreign_wreck_logged {
                        self.islands[isl_id as usize].foreign_wreck_logged = true;
                        self.push_chronicle(isl_id, 7, 0, 0, 0.0, 0);
                    }
                    break;
                }
            }
        }

        // Wildlife roaming & slow island-scoped prey reproduction (permanent extinction if 0!)
        let mut prey_counts = [0u32; MAX_ISLANDS];
        for wl in &self.wildlife {
            if wl.kind == 0 && (wl.island_id as usize) < MAX_ISLANDS {
                prey_counts[wl.island_id as usize] += 1;
            }
        }
        let mut new_prey = Vec::new();
        for wl in &mut self.wildlife {
            wl.phase += 0.18;
            let dirs: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
            if self.tick % 2 == 0 {
                let d_idx = self.env_rng.range_usize(0, 4);
                let nx = (wl.x as isize + dirs[d_idx].0).clamp(1, n as isize - 2) as usize;
                let ny = (wl.y as isize + dirs[d_idx].1).clamp(1, n as isize - 2) as usize;
                let ci = ny * n + nx;
                if self.island_map[ci] == wl.island_id as i8 && self.elev[ci] >= 0.17 {
                    // Wild beasts keep away from lit campfires
                    let near_fire = self.structs.iter().any(|s| {
                        s.kind == 1 && s.extra != 0 && s.x.abs_diff(nx) + s.y.abs_diff(ny) <= 4
                    });
                    if !(wl.kind == 1 && near_fire) {
                        wl.heading = (dirs[d_idx].1 as f32).atan2(dirs[d_idx].0 as f32);
                        wl.x = nx;
                        wl.y = ny;
                    }
                }
                wl.fx += (wl.x as f32 - wl.fx) * 0.35;
                wl.fy += (wl.y as f32 - wl.fy) * 0.35;
            }
            if wl.kind == 0 && prey_counts[wl.island_id as usize] >= 2 && prey_counts[wl.island_id as usize] < 10 {
                wl.repro_ticks = wl.repro_ticks.saturating_add(1);
                let ci = wl.y * n + wl.x;
                if wl.repro_ticks >= 320 && (self.fruit[ci] > 0.32 || self.timber[ci] > 0.35) && self.env_rng.next_f64() < 0.25 {
                    wl.repro_ticks = 0;
                    new_prey.push(Wildlife {
                        island_id: wl.island_id,
                        kind: 0,
                        x: wl.x,
                        y: wl.y,
                        fx: wl.fx,
                        fy: wl.fy,
                        energy: 0.85,
                        heading: wl.heading,
                        phase: 0.0,
                        repro_ticks: 0,
                    });
                    prey_counts[wl.island_id as usize] += 1;
                }
            }
        }
        for np in new_prey {
            if self.wildlife.len() < MAX_WILDLIFE {
                self.wildlife.push(np);
            }
        }

        // Gliding seabirds (occasionally cross to another island!)
        let count_i = self.island_count;
        for b in &mut self.birds {
            b.phase += 0.22;
            b.retarget_ticks = b.retarget_ticks.saturating_sub(1);
            if b.retarget_ticks == 0 && count_i > 0 {
                if self.env_rng.next_f64() < 0.22 {
                    b.target_island = self.env_rng.range_usize(0, count_i) as u8;
                } else {
                    b.target_island = b.island_id;
                }
                b.retarget_ticks = self.env_rng.range_usize(70, 180) as u16;
            }
            let tgt = &self.islands[b.target_island as usize];
            let dx = tgt.cx - b.fx;
            let dy = tgt.cy - b.fy;
            let dist = (dx * dx + dy * dy).sqrt().max(0.1);
            let want_ang = if dist > tgt.radius * 1.15 {
                dy.atan2(dx)
            } else {
                dy.atan2(dx) + 1.32 // Circle gently above reef/shore
            };
            let mut diff = want_ang - b.heading;
            while diff > core::f32::consts::PI { diff -= core::f32::consts::TAU; }
            while diff < -core::f32::consts::PI { diff += core::f32::consts::TAU; }
            b.heading += diff * 0.08;
            b.fx = (b.fx + b.heading.cos() * b.speed).clamp(2.0, (n - 3) as f32);
            b.fy = (b.fy + b.heading.sin() * b.speed).clamp(2.0, (n - 3) as f32);
            if dist < tgt.radius * 0.9 {
                b.island_id = b.target_island;
            }
        }
    }
}
