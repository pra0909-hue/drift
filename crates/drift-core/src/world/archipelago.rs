use super::*;

impl DriftWorld {
    /// Generates 3–5 well-separated islands with distinct archetypes and smooth radial topography.
    pub(super) fn generate_archipelago(&mut self) {
        let count = 3 + self.env_rng.range_usize(0, 3); // 3, 4, or 5 islands
        self.island_count = count;

        // Shuffle archetype pool [0=Jungle, 1=Reef, 2=Volcanic, 3=Atoll, 4=Barren]
        let mut archs = [0u8, 1, 2, 3, 4];
        for i in (1..5).rev() {
            let j = self.env_rng.range_usize(0, i + 1);
            archs.swap(i, j);
        }

        let n_f = self.n as f32;
        let base_ang = self.env_rng.next_f64() * core::f64::consts::TAU;
        let mut centers = [(0.0f32, 0.0f32, 0.0f32); MAX_ISLANDS];

        for idx in 0..count {
            let arch = archs[idx];
            let radius = match arch {
                0 => self.env_rng.range_f64(19.5, 23.5) as f32, // Jungle (generous)
                1 => self.env_rng.range_f64(17.0, 20.8) as f32, // Reef
                2 => self.env_rng.range_f64(18.5, 22.5) as f32, // Volcanic
                3 => self.env_rng.range_f64(16.8, 20.0) as f32, // Atoll
                _ => self.env_rng.range_f64(16.2, 19.5) as f32, // Barren
            };

            let (cx, cy) = if count == 3 {
                let ang = base_ang + (idx as f64) * (core::f64::consts::TAU / 3.0) + self.env_rng.range_f64(-0.18, 0.18);
                let dist = n_f * 0.305;
                (n_f * 0.5 + (ang.cos() as f32) * dist, n_f * 0.5 + (ang.sin() as f32) * dist)
            } else if count == 4 {
                let ang = base_ang + (idx as f64) * (core::f64::consts::TAU / 4.0) + self.env_rng.range_f64(-0.14, 0.14);
                let dist = n_f * 0.320;
                (n_f * 0.5 + (ang.cos() as f32) * dist, n_f * 0.5 + (ang.sin() as f32) * dist)
            } else if idx == 0 {
                (
                    n_f * 0.5 + self.env_rng.range_f64(-3.0, 3.0) as f32,
                    n_f * 0.5 + self.env_rng.range_f64(-3.0, 3.0) as f32,
                )
            } else {
                let ang = base_ang + ((idx - 1) as f64) * (core::f64::consts::TAU / 4.0) + self.env_rng.range_f64(-0.12, 0.12);
                let dist = n_f * 0.365;
                (n_f * 0.5 + (ang.cos() as f32) * dist, n_f * 0.5 + (ang.sin() as f32) * dist)
            };

            let margin = radius + 6.0;
            let cx = cx.clamp(margin, n_f - margin);
            let cy = cy.clamp(margin, n_f - margin);
            centers[idx] = (cx, cy, radius);

            let (fert_b, wood_b, fish_b, cold_b) = match arch {
                0 => (1.28, 1.35, 0.85, 0.72), // Jungle: abundant fruit/wood, mild cold
                1 => (0.85, 0.80, 1.45, 1.08), // Reef: rich coastal fishing, breezy
                2 => (1.32, 1.05, 0.90, 0.85), // Volcanic: fertile soil, eruption risk
                3 => (0.88, 0.78, 1.15, 0.82), // Atoll: calm lagoon, limited land
                _ => (0.56, 0.52, 0.72, 1.32), // Barren: harsh & sparse
            };

            let dialect = -0.80 + (idx as f32) * (1.60 / ((count - 1).max(1) as f32));
            let name_seed = (self.env_rng.next_u32() & 0x00FF_FFFF).max(1);
            let hue_base = match arch {
                0 => 0.44_f32, // jungle emerald-teal
                1 => 0.58,     // reef cobalt
                2 => 0.05,     // volcanic terracotta
                3 => 0.12,     // atoll saffron
                _ => 0.96,     // barren coral-rose
            };
            let sail_hue = (hue_base + ((name_seed % 100) as f32) * 0.0008).fract();

            self.islands[idx] = Island {
                valid: true,
                id: idx as u8,
                archetype: arch,
                cx,
                cy,
                radius,
                land_tiles: 0,
                spring_x: cx.round() as usize,
                spring_y: cy.round() as usize,
                dialect_origin: dialect,
                name_seed,
                fertility_bias: fert_b,
                wood_bias: wood_b,
                fish_bias: fish_b,
                cold_bias: cold_b,
                sail_hue,
                ..Island::default()
            };
        }

        // Enforce wide sweeping ocean straits (>= 24-tile rim buffer) between islands
        for _ in 0..24 {
            let mut moved = false;
            for i in 0..count {
                for j in (i + 1)..count {
                    let dx = centers[j].0 - centers[i].0;
                    let dy = centers[j].1 - centers[i].1;
                    let dist = (dx * dx + dy * dy).sqrt().max(0.01);
                    let min_sep = centers[i].2 + centers[j].2 + 24.0;
                    if dist < min_sep {
                        let push = (min_sep - dist) * 0.52;
                        let ux = dx / dist;
                        let uy = dy / dist;
                        centers[i].0 -= ux * push;
                        centers[i].1 -= uy * push;
                        centers[j].0 += ux * push;
                        centers[j].1 += uy * push;
                        moved = true;
                    }
                }
            }
            for i in 0..count {
                let m = centers[i].2 + 6.0;
                centers[i].0 = centers[i].0.clamp(m, n_f - m);
                centers[i].1 = centers[i].1.clamp(m, n_f - m);
                self.islands[i].cx = centers[i].0;
                self.islands[i].cy = centers[i].1;
            }
            if !moved {
                break;
            }
        }

        // Build smooth heightmap per island with guaranteed ocean separation
        let n = self.n;
        let phase_a = (self.seed & 0xFFFF) as f32 * 0.019;
        for y in 0..n {
            for x in 0..n {
                let ci = y * n + x;
                let xf = x as f32;
                let yf = y as f32;

                let mut best_e = 0.0_f32;
                let mut best_isl: i8 = -1;

                for idx in 0..count {
                    let isl = &self.islands[idx];
                    let dx = xf - isl.cx;
                    let dy = yf - isl.cy;
                    let r_raw = (dx * dx + dy * dy).sqrt();
                    let ang = dy.atan2(dx);
                    let seed_p = (idx as f32) * 2.13 + phase_a;
                    let coast_wobble = (ang * 3.0 + seed_p).sin() * 0.10
                        + (ang * 5.0 - seed_p * 1.4).cos() * 0.055;
                    let eff_r = isl.radius * (1.0 + coast_wobble);
                    let rn = r_raw / eff_r.max(1.0);
                    if rn > 1.38 {
                        continue;
                    }

                    let ridge = ((xf * 0.19 + seed_p).sin() * (yf * 0.17 - seed_p).cos()) * 0.08
                        + ((xf * 0.37 - seed_p).cos() * (yf * 0.31 + seed_p).sin()) * 0.035;

                    let mut h = if rn <= 1.0 {
                        let dome = (1.0 - rn * rn).max(0.0);
                        match isl.archetype {
                            2 => 0.14 + dome.powf(1.25) * 0.96 + ridge, // Volcanic tall peak
                            3 => {
                                // Atoll ring with shallow lagoon inside rn < 0.42
                                let ring = (-((rn - 0.64) / 0.25).powi(2)).exp();
                                let lagoon = if rn < 0.44 { -0.18 * (1.0 - rn / 0.44) } else { 0.0 };
                                0.08 + ring * 0.40 + lagoon + ridge * 0.55
                            }
                            0 => 0.14 + dome.powf(0.85) * 0.62 + ridge, // Jungle hills
                            1 => 0.14 + dome.powf(0.95) * 0.52 + ridge * 1.25, // Reef crags
                            _ => 0.14 + dome.powf(1.05) * 0.48 + ridge * 0.9, // Barren flat plateau
                        }
                    } else {
                        // Gentle turquoise shallow reef shelf fading into deep sea
                        let shelf = (1.0 - (rn - 1.0) / 0.38).max(0.0);
                        shelf * shelf * 0.135
                    };

                    h = h.clamp(0.0, 1.15);
                    if h > best_e {
                        best_e = h;
                        if h >= 0.14 {
                            best_isl = idx as i8;
                        }
                    }
                }

                self.elev[ci] = best_e;
                self.island_map[ci] = best_isl;
                if best_isl >= 0 {
                    self.islands[best_isl as usize].land_tiles += 1;
                }
            }
        }

        // Place freshwater spring(s) on interior land per island & compute freshwater field
        for idx in 0..count {
            let isl_id = idx as i8;
            let cx = self.islands[idx].cx;
            let cy = self.islands[idx].cy;
            let arch = self.islands[idx].archetype;

            let mut sx = cx.round() as usize;
            let mut sy = cy.round() as usize;
            let mut best_score = -999.0_f32;
            let r_scan = self.islands[idx].radius.ceil() as isize;
            for dy in -r_scan..=r_scan {
                for dx in -r_scan..=r_scan {
                    let x = (cx.round() as isize + dx).clamp(1, n as isize - 2) as usize;
                    let y = (cy.round() as isize + dy).clamp(1, n as isize - 2) as usize;
                    let ci = y * n + x;
                    if self.island_map[ci] != isl_id {
                        continue;
                    }
                    let e = self.elev[ci];
                    let dist = ((dx * dx + dy * dy) as f32).sqrt();
                    let want_d = if arch == 3 {
                        self.islands[idx].radius * 0.56
                    } else if arch == 2 {
                        self.islands[idx].radius * 0.32
                    } else {
                        self.islands[idx].radius * 0.18
                    };
                    if e >= 0.24 && (arch != 2 || e < 0.88) {
                        let sc = -(dist - want_d).abs() * 0.25 + e * 0.5;
                        if sc > best_score {
                            best_score = sc;
                            sx = x;
                            sy = y;
                        }
                    }
                }
            }
            self.islands[idx].spring_x = sx;
            self.islands[idx].spring_y = sy;

            let water_reach = match arch {
                0 => 18.0_f32,
                2 => 16.5,
                3 => 13.5,
                1 => 14.0,
                _ => 11.0,
            };
            for y in 0..n {
                for x in 0..n {
                    let ci = y * n + x;
                    if self.island_map[ci] != isl_id {
                        continue;
                    }
                    let d = (((x as f32 - sx as f32).powi(2)) + ((y as f32 - sy as f32).powi(2))).sqrt();
                    let fw = (1.0 - d / water_reach).clamp(0.0, 1.0);
                    let base_dew = if arch == 0 { 0.22 } else if arch == 4 { 0.08 } else { 0.14 };
                    self.freshwater[ci] = (fw * 0.88 + base_dew).clamp(0.0, 1.0);
                }
            }
        }
    }

    pub(super) fn spawn_initial_ecology(&mut self) {
        let n = self.n;
        let phase = (self.seed & 0xFFF) as f32 * 0.031;

        for y in 0..n {
            for x in 0..n {
                let ci = y * n + x;
                let e = self.elev[ci];
                let iid = self.island_map[ci];
                if iid >= 0 {
                    let isl = &self.islands[iid as usize];
                    let fw = self.freshwater[ci];
                    let wave = ((x as f32 * 0.29 + phase).sin() * (y as f32 * 0.25 - phase).cos() + 1.0) * 0.5;
                    // Fruit palms/trees near beach/lowland
                    if (0.16..0.58).contains(&e) {
                        self.fruit[ci] = ((0.35 + fw * 0.55) * isl.fertility_bias * (0.65 + 0.55 * wave)).clamp(0.0, 1.0);
                    }
                    // Timber forests on interior hills
                    if e >= 0.22 && (isl.archetype != 2 || e < 0.82) {
                        self.timber[ci] = ((0.28 + fw * 0.62) * isl.wood_bias * (0.55 + 0.65 * wave)).clamp(0.0, 1.0);
                    }
                    // Medicinal herbs near freshwater springs & damp groves
                    if fw > 0.35 && e >= 0.20 {
                        self.herb[ci] = ((fw - 0.25) * 0.95 * isl.fertility_bias).clamp(0.0, 0.95);
                    }
                } else if e >= 0.03 {
                    // Shallow reef coastal fish stock
                    let mut near_isl_bias = 1.0_f32;
                    for idx in 0..self.island_count {
                        let isl = &self.islands[idx];
                        let d = (((x as f32 - isl.cx).powi(2)) + ((y as f32 - isl.cy).powi(2))).sqrt();
                        if d < isl.radius * 1.45 {
                            near_isl_bias = isl.fish_bias;
                            break;
                        }
                    }
                    self.fish[ci] = (0.42 + 0.45 * ((x as f32 * 0.21 + y as f32 * 0.17).sin() * 0.5 + 0.5)) * near_isl_bias;
                    self.fish[ci] = self.fish[ci].clamp(0.10, 1.0);
                }
            }
        }

        // Spawn wildlife (prey + occasional deep-forest wild beast) and seabirds per island
        for idx in 0..self.island_count {
            let isl_id = idx as u8;
            let arch = self.islands[idx].archetype;
            let prey_n = match arch {
                0 => 6,
                2 => 5,
                1 => 3,
                3 => 3,
                _ => 2,
            };
            let beast_n = if arch == 0 || (arch == 2 && self.env_rng.next_f64() < 0.65) || (arch == 4 && self.env_rng.next_f64() < 0.45) {
                1
            } else {
                0
            };

            let mut spawned_prey = 0usize;
            for _ in 0..48 {
                if spawned_prey >= prey_n || self.wildlife.len() >= MAX_WILDLIFE {
                    break;
                }
                let x = self.env_rng.range_usize(1, n - 1);
                let y = self.env_rng.range_usize(1, n - 1);
                let ci = y * n + x;
                if self.island_map[ci] == idx as i8 && self.elev[ci] >= 0.20 {
                    self.wildlife.push(Wildlife {
                        island_id: isl_id,
                        kind: 0,
                        x,
                        y,
                        fx: x as f32,
                        fy: y as f32,
                        energy: 0.85,
                        heading: self.env_rng.next_f64() as f32 * core::f32::consts::TAU,
                        phase: self.env_rng.next_f64() as f32,
                        repro_ticks: 0,
                    });
                    spawned_prey += 1;
                }
            }
            if spawned_prey > 0 {
                self.islands[idx].had_prey = true;
            }

            if beast_n > 0 && self.wildlife.len() < MAX_WILDLIFE {
                for _ in 0..32 {
                    let x = self.env_rng.range_usize(1, n - 1);
                    let y = self.env_rng.range_usize(1, n - 1);
                    let ci = y * n + x;
                    if self.island_map[ci] == idx as i8 && self.elev[ci] >= 0.30 {
                        self.wildlife.push(Wildlife {
                            island_id: isl_id,
                            kind: 1,
                            x,
                            y,
                            fx: x as f32,
                            fy: y as f32,
                            energy: 1.0,
                            heading: self.env_rng.next_f64() as f32 * core::f32::consts::TAU,
                            phase: self.env_rng.next_f64() as f32,
                            repro_ticks: 0,
                        });
                        break;
                    }
                }
            }

            // Seabirds gliding over reefs & occasionally flying between islands
            let bird_n = 5 + self.env_rng.range_usize(0, 3);
            for _ in 0..bird_n {
                if self.birds.len() >= MAX_BIRDS {
                    break;
                }
                let ang = self.env_rng.next_f64() as f32 * core::f32::consts::TAU;
                let dist = self.islands[idx].radius * self.env_rng.range_f64(0.4, 1.35) as f32;
                let bx = (self.islands[idx].cx + ang.cos() * dist).clamp(4.0, (n - 5) as f32);
                let by = (self.islands[idx].cy + ang.sin() * dist).clamp(4.0, (n - 5) as f32);
                self.birds.push(Bird {
                    island_id: isl_id,
                    target_island: isl_id,
                    fx: bx,
                    fy: by,
                    altitude: self.env_rng.range_f64(7.5, 13.5) as f32,
                    heading: ang + 1.57,
                    speed: self.env_rng.range_f64(0.28, 0.52) as f32,
                    phase: self.env_rng.next_f64() as f32 * 6.28,
                    retarget_ticks: self.env_rng.range_usize(40, 140) as u16,
                });
            }
        }
    }

    pub(super) fn spawn_initial_castaways(&mut self) {
        let n = self.n;
        for idx in 0..self.island_count {
            let isl_id = idx as u8;
            let isl_cx = self.islands[idx].cx;
            let isl_cy = self.islands[idx].cy;
            let isl_r = self.islands[idx].radius;
            let isl_dialect = self.islands[idx].dialect_origin;
            let isl_sx = self.islands[idx].spring_x;
            let isl_sy = self.islands[idx].spring_y;

            // Choose a landing beach facing outward
            let land_ang = self.env_rng.next_f64() * core::f64::consts::TAU;
            let mut bx = isl_cx.round() as usize;
            let mut by = isl_cy.round() as usize;
            let mut found_beach = false;
            for step in 0..16 {
                let rr = isl_r * (0.62 + (step as f32) * 0.035);
                let tx = (isl_cx + (land_ang.cos() as f32) * rr).round().clamp(2.0, (n - 3) as f32) as usize;
                let ty = (isl_cy + (land_ang.sin() as f32) * rr).round().clamp(2.0, (n - 3) as f32) as usize;
                let ci = ty * n + tx;
                if self.island_map[ci] == idx as i8 && self.elev[ci] >= 0.14 && self.elev[ci] < 0.36 {
                    bx = tx;
                    by = ty;
                    found_beach = true;
                    break;
                }
            }
            if !found_beach {
                bx = isl_sx;
                by = isl_sy;
            }

            // Starter driftwood on landing beach so castaways can kindle their first fire quickly
            if self.flotsam.len() < MAX_FLOTSAM {
                self.flotsam.push(Flotsam {
                    x: bx,
                    y: by,
                    island_id: isl_id,
                    kind: 1,
                    ttl: 900,
                });
            }

            // 2 or 3 unrelated pairs (4 or 6 young adult founders, balanced M/F)
            let pairs = if self.evo_rng.next_f64() < 0.55 { 3usize } else { 2usize };
            let total_founders = pairs * 2;
            for f_idx in 0..total_founders {
                if self.agents.len() >= MAX_POP {
                    break;
                }
                let sex = (f_idx % 2) as u8;
                let mut px = bx;
                let mut py = by;
                for attempt in 0..16 {
                    let dx = (attempt as isize % 5) - 2;
                    let dy = (attempt as isize / 5) - 2;
                    let tx = (bx as isize + dx).clamp(1, n as isize - 2) as usize;
                    let ty = (by as isize + dy).clamp(1, n as isize - 2) as usize;
                    if self.island_map[ty * n + tx] == idx as i8 && self.elev[ty * n + tx] >= 0.14 {
                        px = tx;
                        py = ty;
                        if attempt >= f_idx {
                            break;
                        }
                    }
                }
                let id = self.next_agent_id;
                self.next_agent_id += 1;
                let name_seed = (self.evo_rng.next_u32() & 0x00FF_FFFF).max(1);
                let age_years = self.evo_rng.range_f64(19.0, 27.0) as f32;
                let lineage_bit = 1u32 << (f_idx.min(15));
                let crowd_pref = self.evo_rng.range_f64(-0.35, 0.55) as f32;
                let bravery = self.evo_rng.range_f64(0.15, 0.85) as f32;
                let imm = self.evo_rng.range_f64(0.35, 0.72) as f32;

                self.agents.push(Castaway {
                    id,
                    name_seed,
                    island_id: isl_id,
                    parent_id: 0,
                    partner_id: 0,
                    cohabit_target_id: 0,
                    cohabit_score: 0.0,
                    lineage_bits: lineage_bit,
                    gen: 1,
                    sex,
                    age_years,
                    x: px,
                    y: py,
                    fx: px as f32,
                    fy: py as f32,
                    home_x: px,
                    home_y: py,
                    has_home: false,
                    satiety: self.agent_rng.range_f64(0.72, 0.90) as f32,
                    hydration: self.agent_rng.range_f64(0.74, 0.92) as f32,
                    warmth: self.agent_rng.range_f64(0.68, 0.88) as f32,
                    energy: self.agent_rng.range_f64(0.74, 0.94) as f32,
                    gut_tone: self.agent_rng.range_f64(-0.18, 0.22) as f32,
                    hunger_ticks: 0,
                    thirst_ticks: 0,
                    cold_ticks: 0,
                    grief_ticks: 0,
                    health_state: 0,
                    disease_ticks: 0,
                    immunity_base: imm,
                    acquired_immunity: 0.0,
                    pregnant_ticks: 0,
                    postpartum_ticks: 0,
                    carry_wood: 1,
                    carry_herb: 0,
                    carry_food: 0.0,
                    last_meal_kind: 0,
                    state: 0,
                    dialect: (isl_dialect + self.evo_rng.range_f64(-0.10, 0.10) as f32).clamp(-1.0, 1.0),
                    crowd_pref,
                    bravery,
                    dir_hint: (f_idx as u8 % 4) + 1,
                    dir_x: if f_idx % 2 == 0 { 1.0 } else { -1.0 },
                    walk_phase: self.agent_rng.next_f64() as f32,
                    boarding_raft_id: 0,
                });
            }

            self.push_chronicle(isl_id, 1, 0, self.islands[idx].name_seed, 0.0, total_founders as u32);
        }
    }
}
