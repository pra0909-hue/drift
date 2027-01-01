use super::*;

#[derive(Clone, Copy)]
struct AgentSnap {
    id: u32,
    island_id: u8,
    x: usize,
    y: usize,
    fx: f32,
    fy: f32,
    sex: u8,
    age_years: f32,
    partner_id: u32,
    parent_id: u32,
    stage: u8,
    pregnant: bool,
    lineage_bits: u32,
}

impl DriftWorld {
    pub(super) fn step_agents(&mut self) {
        let n = self.n;
        let ticks_per_year = (self.ticks_per_season * 4) as f32;
        let dt_years = 1.0 / ticks_per_year;
        let is_winter = self.season == 4;
        let is_rain = self.weather_kind == 2;
        let is_storm = self.weather_kind == 3;
        let is_cold_wind = self.weather_kind == 4;

        // Precompute island counts & occupancy scratch
        self.occ_scratch.fill(0);
        let mut island_fires = [0u32; MAX_ISLANDS];
        let mut island_huts = [0u32; MAX_ISLANDS];
        let mut island_stores = [0u32; MAX_ISLANDS];
        let mut island_pop = [0u32; MAX_ISLANDS];
        for st in &self.structs {
            let iid = st.island_id as usize;
            if iid < self.island_count {
                if st.kind == 1 && st.extra != 0 {
                    island_fires[iid] += 1;
                } else if st.kind == 2 || st.kind == 3 {
                    island_huts[iid] += 1;
                } else if st.kind == 4 {
                    island_huts[iid] += 1;
                    island_stores[iid] += 1;
                }
            }
        }
        for ag in &self.agents {
            let iid = ag.island_id as usize;
            if iid < self.island_count {
                island_pop[iid] += 1;
            }
            if ag.x < n && ag.y < n {
                let ci = ag.y * n + ag.x;
                self.occ_scratch[ci] = self.occ_scratch[ci].saturating_add(1);
            }
        }

        // Snapshot minimal agent data to avoid borrow conflicts during interaction checks
        let mut snaps: Vec<AgentSnap> = Vec::with_capacity(self.agents.len());
        for ag in &self.agents {
            snaps.push(AgentSnap {
                id: ag.id,
                island_id: ag.island_id,
                x: ag.x,
                y: ag.y,
                fx: ag.fx,
                fy: ag.fy,
                sex: ag.sex,
                age_years: ag.age_years,
                partner_id: ag.partner_id,
                parent_id: ag.parent_id,
                stage: ag.stage(),
                pregnant: ag.pregnant_ticks > 0,
                lineage_bits: ag.lineage_bits,
            });
        }

        let focused_id = self.focused_agent_id;
        let srp_warmth_axis = self.srp.axes[0];
        let srp_mood_axis = self.srp.axes[1];
        let active_disaster = self.disaster.clone();

        let mut death_causes: Vec<(usize, u8)> = Vec::new(); // (agent_idx, cause)
        let mut births: Vec<Castaway> = Vec::new();
        let mut new_partners: Vec<(u32, u32)> = Vec::new();
        let mut chronicle_queue: Vec<(u8, u8, u32, u32, f32, u32)> = Vec::new();
        let mut focus_ev_add: u32 = 0;

        // Track newly placed structures this tick so agents don't stack on top of each other
        // (x, y, island_id, owner_seed, owner_meta, owner_age)
        let mut new_fires: Vec<(usize, usize, u8, u32, u8, f32)> = Vec::new();
        let mut new_bivouacs: Vec<(usize, usize, u8, u32, u8, f32)> = Vec::new();
        let mut new_stores: Vec<(usize, usize, u8, u32, u8, f32)> = Vec::new();
        let mut remove_flotsam: Vec<usize> = Vec::new();
        let mut remove_wildlife: Vec<usize> = Vec::new();

        for idx in 0..self.agents.len() {
            if self.agents[idx].boarding_raft_id != 0 {
                self.agents[idx].age_years += dt_years;
                self.agents[idx].walk_phase += 0.12;
                continue;
            }
            let is_focused = self.agents[idx].id == focused_id;
            let iid = self.agents[idx].island_id as usize;
            if iid >= self.island_count {
                continue;
            }
            let isl_cold = self.islands[iid].cold_bias;
            let isl_cx = self.islands[iid].cx;
            let isl_cy = self.islands[iid].cy;
            let isl_land = self.islands[iid].land_tiles;
            let isl_dialect = self.islands[iid].dialect_origin;
            let isl_has_store = island_stores[iid] > 0;

            let mut ag = self.agents[idx].clone();
            ag.age_years += dt_years;
            ag.walk_phase += 0.24;
            ag.grief_ticks = ag.grief_ticks.saturating_sub(1);
            ag.postpartum_ticks = ag.postpartum_ticks.saturating_sub(1);

            let stage = ag.stage();
            let my_disaster = active_disaster.as_ref().filter(|d| d.island_id == ag.island_id);
            let in_drought = my_disaster.map(|d| d.kind == 3).unwrap_or(false);
            let in_eruption = my_disaster.map(|d| d.kind == 2).unwrap_or(false);
            let in_typhoon = my_disaster.map(|d| d.kind == 1).unwrap_or(false);

            // Proximity scan: fire, shelter, grave, flotsam, prey, beast
            let mut near_lit_fire = false;
            let mut near_lit_fire_dist = 999usize;
            let mut near_unlit_fire_idx: Option<usize> = None;
            let mut near_tend_fire_idx: Option<usize> = None;
            let mut near_bivouac_idx: Option<usize> = None;
            let mut near_repair_idx: Option<usize> = None;
            let mut near_shelter = false;
            let mut near_grave = false;
            let mut any_fire_x = isl_cx;
            let mut any_fire_y = isl_cy;
            let mut has_any_fire = false;
            let mut min_fire_dist = 999.0_f32;
            let mut any_shelter_x = isl_cx;
            let mut any_shelter_y = isl_cy;
            let mut has_any_shelter = false;
            let mut min_shelter_dist = 999.0_f32;

            for (si, st) in self.structs.iter().enumerate() {
                if st.island_id != ag.island_id {
                    continue;
                }
                let d = st.x.abs_diff(ag.x) + st.y.abs_diff(ag.y);
                match st.kind {
                    1 => {
                        if st.extra != 0 {
                            let df = ((st.x as f32 - ag.fx).powi(2) + (st.y as f32 - ag.fy).powi(2)).sqrt();
                            if df < min_fire_dist {
                                min_fire_dist = df;
                                any_fire_x = st.x as f32;
                                any_fire_y = st.y as f32;
                                has_any_fire = true;
                            }
                            if d <= 4 {
                                near_lit_fire = true;
                                if d < near_lit_fire_dist {
                                    near_lit_fire_dist = d;
                                }
                            }
                            if d <= 2 && st.fuel_or_hp < 0.65 && near_tend_fire_idx.is_none() {
                                near_tend_fire_idx = Some(si);
                            }
                        } else if d <= 2 && near_unlit_fire_idx.is_none() {
                            near_unlit_fire_idx = Some(si);
                        }
                    }
                    2 | 3 | 4 => {
                        let ds = ((st.x as f32 - ag.fx).powi(2) + (st.y as f32 - ag.fy).powi(2)).sqrt();
                        if ds < min_shelter_dist {
                            min_shelter_dist = ds;
                            any_shelter_x = st.x as f32;
                            any_shelter_y = st.y as f32;
                            has_any_shelter = true;
                        }
                        if d <= 2 {
                            near_shelter = true;
                        }
                        if st.kind == 2 && d <= 3 && near_bivouac_idx.is_none() {
                            near_bivouac_idx = Some(si);
                        }
                        if d <= 2 && st.fuel_or_hp < 0.58 && near_repair_idx.is_none() {
                            near_repair_idx = Some(si);
                        }
                    }
                    5 => {
                        if d <= 2 {
                            near_grave = true;
                        }
                    }
                    _ => {}
                }
            }

            // 1. Needs metabolism
            let store_bonus = if isl_has_store { 0.80 } else { 1.0 };
            let preg_drain = if ag.pregnant_ticks > 0 { 0.0012 } else { 0.0 };
            let stage_food_mul = match stage {
                0 => 0.45,
                1 => 0.68,
                2 => 0.85,
                _ => 1.0,
            };
            let arch_drain = match self.islands[iid].archetype {
                4 => 1.32_f32, // Barren: harsher foraging effort
                3 => 1.12,     // Atoll: exposed sea breeze
                _ => 1.0,
            };
            let sat_drain = ((0.0062 * stage_food_mul + preg_drain) * store_bonus * arch_drain)
                + if in_typhoon || in_drought { 0.0022 } else { 0.0 }
                + if is_winter { 0.0014 } else { 0.0 };
            let hyd_drain = 0.0064 * stage_food_mul * arch_drain + if in_drought { 0.0052 } else { 0.0 };

            ag.satiety = (ag.satiety - sat_drain).max(0.0);
            ag.hydration = (ag.hydration - hyd_drain).max(0.0);

            let ambient_warmth = (0.62
                - if is_winter { 0.30 } else { 0.0 }
                - if is_cold_wind { 0.20 } else { 0.0 }
                - if is_storm || in_typhoon { 0.24 } else if is_rain { 0.11 } else { 0.0 })
                * (1.0 - (isl_cold - 1.0) * 0.65);
            let mut target_warmth = ambient_warmth.clamp(0.06, 0.90);
            if near_lit_fire {
                target_warmth = (target_warmth + 0.48).min(1.0);
            }
            if near_shelter {
                target_warmth = (target_warmth + 0.24).min(1.0);
                if (is_rain || is_storm || in_typhoon) && is_focused {
                    focus_ev_add |= FEV_STORM_SHELTER;
                }
            }
            ag.warmth = (ag.warmth + (target_warmth - ag.warmth) * 0.055).clamp(0.0, 1.0);

            // Rest & energy
            let energy_drain = if ag.state == 4 {
                -0.032 - if near_lit_fire || near_shelter { 0.022 } else { 0.0 }
            } else if ag.pregnant_ticks > 0 {
                0.0075
            } else if ag.state == 3 {
                0.0085
            } else {
                0.0042
            };
            ag.energy = (ag.energy - energy_drain).clamp(0.0, 1.0);

            if is_focused && near_grave && self.agent_rng.next_f64() < 0.08 {
                focus_ev_add |= FEV_PASSED_GRAVE;
            }
            if is_focused && self.focus_vortex_ttl > 0.0 {
                focus_ev_add |= FEV_HEARD_VOICE;
            }

            // Infant care boost when near parent or any adult
            let mut parent_snap: Option<AgentSnap> = None;
            let mut partner_snap: Option<AgentSnap> = None;
            let mut nearest_adult: Option<AgentSnap> = None;
            let mut nearest_adult_d = 999usize;
            let mut near_people = 0u32;

            for sn in &snaps {
                if sn.id == ag.id || sn.island_id != ag.island_id {
                    continue;
                }
                let d = sn.x.abs_diff(ag.x) + sn.y.abs_diff(ag.y);
                if d <= 5 {
                    near_people += 1;
                }
                if sn.id == ag.parent_id {
                    parent_snap = Some(*sn);
                }
                if sn.id == ag.partner_id {
                    partner_snap = Some(*sn);
                }
                if sn.stage == 3 && d < nearest_adult_d {
                    nearest_adult_d = d;
                    nearest_adult = Some(*sn);
                }
            }
            if stage == 0 {
                // Foster care if parent vanished
                if parent_snap.is_none() {
                    if let Some(ad) = nearest_adult {
                        ag.parent_id = ad.id;
                        parent_snap = Some(ad);
                    }
                }
                if let Some(ps) = parent_snap {
                    if ps.x.abs_diff(ag.x) + ps.y.abs_diff(ag.y) <= 2 {
                        ag.satiety = (ag.satiety + 0.015).min(0.95);
                        ag.hydration = (ag.hydration + 0.016).min(0.95);
                        ag.warmth = (ag.warmth + 0.018).min(0.96);
                    }
                }
            } else if stage == 1 && nearest_adult_d <= 3 {
                ag.satiety = (ag.satiety + 0.008).min(0.92);
                ag.hydration = (ag.hydration + 0.009).min(0.92);
            }

            // If carrying spare food & low satiety, eat it
            if ag.satiety < 0.48 && ag.carry_food > 0.15 {
                let take = ag.carry_food.min(0.45);
                ag.carry_food -= take;
                ag.satiety = (ag.satiety + take * 0.9).min(1.0);
            }

            // 2. Survival actions at current tile
            let ci = ag.y * n + ag.x;
            let mut acted = false;

            // Disaster alert
            if my_disaster.is_some() && is_focused {
                focus_ev_add |= FEV_DISASTER_FLEE;
            }

            // Drink freshwater
            if ag.hydration < 0.72 && self.freshwater[ci] >= 0.34 {
                ag.hydration = (ag.hydration + 0.34).min(1.0);
                if is_focused {
                    focus_ev_add |= FEV_DRANK_SPRING;
                }
                acted = true;
            }

            // Beach flotsam pickup (children & adults)
            if stage >= 2 {
                let mut found_fi: Option<usize> = None;
                for (fi, fl) in self.flotsam.iter().enumerate() {
                    if fl.island_id == ag.island_id
                        && !remove_flotsam.contains(&fi)
                        && fl.x.abs_diff(ag.x) + fl.y.abs_diff(ag.y) <= 1
                    {
                        found_fi = Some(fi);
                        break;
                    }
                }
                if let Some(fi) = found_fi {
                    let kind = self.flotsam[fi].kind;
                    remove_flotsam.push(fi);
                    match kind {
                        1 => {
                            ag.carry_wood = (ag.carry_wood + 2).min(5);
                        }
                        2 => {
                            ag.warmth = (ag.warmth + 0.25).min(1.0);
                            ag.energy = (ag.energy + 0.22).min(1.0);
                            ag.carry_food = (ag.carry_food + 0.35).min(1.5);
                        }
                        3 => {
                            ag.satiety = (ag.satiety + 0.28).min(1.0);
                            ag.last_meal_kind = 1;
                            self.fruit[ci] = (self.fruit[ci] + 0.32).min(1.0);
                        }
                        _ => {
                            ag.carry_wood = (ag.carry_wood + 1).min(5);
                            ag.gut_tone = (ag.gut_tone - 0.14).clamp(-1.0, 1.0);
                            if is_focused {
                                focus_ev_add |= FEV_FOREIGN_WRECK;
                            }
                        }
                    }
                    if is_focused {
                        focus_ev_add |= FEV_FOUND_FLOTSAM;
                    }
                    acted = true;
                }
            }

            // Forage fruit / herb / coastal fish / timber
            if stage >= 1 && ag.satiety < 0.78 && self.fruit[ci] > 0.16 {
                let take = self.fruit[ci].min(0.18);
                self.fruit[ci] -= take;
                ag.satiety = (ag.satiety + 0.23 * (take / 0.18)).min(1.0);
                ag.hydration = (ag.hydration + 0.06).min(1.0);
                ag.last_meal_kind = 1;
                ag.state = 1;
                if is_focused {
                    focus_ev_add |= FEV_ATE_FRUIT;
                }
                acted = true;
            }
            if !acted && stage >= 2 && ag.satiety < 0.75 {
                let dirs: [(isize, isize); 4] = [(1, 0), (-1, 0), (0, 1), (0, -1)];
                for &(dx, dy) in &dirs {
                    let nx = (ag.x as isize + dx).clamp(0, n as isize - 1) as usize;
                    let ny = (ag.y as isize + dy).clamp(0, n as isize - 1) as usize;
                    let nci = ny * n + nx;
                    if self.elev[nci] < 0.14 && self.fish[nci] > 0.18 {
                        let take = self.fish[nci].min(0.18);
                        self.fish[nci] -= take;
                        ag.satiety = (ag.satiety + 0.36 * (take / 0.18)).min(1.0);
                        ag.last_meal_kind = 2;
                        ag.state = 1;
                        if is_focused {
                            focus_ev_add |= FEV_CAUGHT_FISH;
                        }
                        acted = true;
                        break;
                    }
                }
            }
            if stage >= 2 && ag.carry_herb < 2 && self.herb[ci] > 0.20 {
                let take = self.herb[ci].min(0.20);
                self.herb[ci] -= take;
                ag.carry_herb += 1;
                if ag.health_state == 2 {
                    ag.last_meal_kind = 4;
                }
                if is_focused {
                    focus_ev_add |= FEV_PICKED_HERB;
                }
            }
            if stage >= 2 && ag.carry_wood < 3 && self.timber[ci] > 0.20 && self.agent_rng.next_f64() < 0.34 {
                let take = self.timber[ci].min(0.14);
                self.timber[ci] -= take;
                ag.carry_wood += 1;
            }

            // Wildlife interactions: prey hunting (permanent island extinction if over-hunted!) & beast scare
            let mut beast_flee_from: Option<(f32, f32)> = None;
            let mut hunted_idx: Option<usize> = None;
            for (wi, wl) in self.wildlife.iter().enumerate() {
                if wl.island_id != ag.island_id || remove_wildlife.contains(&wi) {
                    continue;
                }
                let d = wl.x.abs_diff(ag.x) + wl.y.abs_diff(ag.y);
                if wl.kind == 1 && d <= 3 {
                    if !near_lit_fire {
                        beast_flee_from = Some((wl.fx, wl.fy));
                        ag.state = 5;
                        ag.gut_tone = (ag.gut_tone - 0.18).clamp(-1.0, 1.0);
                        ag.energy = (ag.energy - 0.03).max(0.0);
                        if is_focused {
                            focus_ev_add |= FEV_BEAST_SCARE;
                        }
                        if d <= 1 && self.agent_rng.next_f64() < 0.032 {
                            // Unprotected encounter with forest beast
                            ag.health_state = 2;
                            ag.disease_ticks = ag.disease_ticks.max(62);
                            if ag.age_years > 60.0 || ag.warmth < 0.25 {
                                death_causes.push((idx, 6));
                            }
                        }
                    }
                } else if wl.kind == 0 && stage >= 3 && ag.satiety < 0.68 && d <= 2 && hunted_idx.is_none() {
                    let hit_prob = 0.22 + ag.bravery * 0.28 + if ag.satiety < 0.38 { 0.18 } else { 0.0 };
                    if self.agent_rng.next_f64() < hit_prob as f64 {
                        hunted_idx = Some(wi);
                    }
                }
            }
            if let Some(wi) = hunted_idx {
                remove_wildlife.push(wi);
                ag.satiety = (ag.satiety + 0.56).min(1.0);
                ag.carry_food = (ag.carry_food + 0.48).min(1.5);
                ag.last_meal_kind = 3;
                if is_focused {
                    focus_ev_add |= FEV_HUNTED_PREY;
                }
                acted = true;
            }

            // Campfire relight / tend / light new fire
            if stage >= 2 && ag.carry_wood >= 1 {
                if let Some(si) = near_unlit_fire_idx {
                    let st = &mut self.structs[si];
                    st.extra = 1;
                    st.fuel_or_hp = 1.0;
                    ag.carry_wood -= 1;
                    ag.state = 2;
                    island_fires[iid] += 1;
                    if is_focused {
                        focus_ev_add |= FEV_LIT_FIRE;
                    }
                    acted = true;
                } else if let Some(si) = near_tend_fire_idx {
                    let st = &mut self.structs[si];
                    st.fuel_or_hp = (st.fuel_or_hp + 0.52).min(1.0);
                    ag.carry_wood -= 1;
                    ag.state = 2;
                    if is_focused {
                        focus_ev_add |= FEV_TENDED_FIRE;
                    }
                    acted = true;
                }
            }
            if !acted && stage >= 3 && ag.carry_wood >= 1 {
                let desired_fires = (1 + island_pop[iid] / 12).min(4);
                let pending_same_isl = new_fires.iter().filter(|f| f.2 == ag.island_id).count() as u32;
                let too_close_fire = min_fire_dist < 8.5
                    || new_fires.iter().any(|f| {
                        f.2 == ag.island_id && f.0.abs_diff(ag.x) + f.1.abs_diff(ag.y) < 8
                    });
                if island_fires[iid] + pending_same_isl < desired_fires
                    && !too_close_fire
                    && self.elev[ci] >= 0.17
                    && self.structs.len() + new_fires.len() + new_bivouacs.len() + new_stores.len() < MAX_STRUCTS
                {
                    new_fires.push((ag.x, ag.y, ag.island_id, ag.name_seed, ag.owner_meta(), ag.age_years));
                    ag.carry_wood -= 1;
                    ag.state = 2;
                    if !self.islands[iid].first_fire_logged {
                        self.islands[iid].first_fire_logged = true;
                        chronicle_queue.push((ag.island_id, 2, ag.id, ag.name_seed, ag.age_years, 0));
                    }
                    if is_focused {
                        focus_ev_add |= FEV_LIT_FIRE;
                    }
                    acted = true;
                }
            }

            // Shelter progression: bivouac (2) -> hut (3) -> store (4) + repair
            if !acted && stage >= 3 && ag.carry_wood >= 1 {
                if let Some(si) = near_repair_idx {
                    let st = &mut self.structs[si];
                    st.fuel_or_hp = (st.fuel_or_hp + 0.42).min(1.0);
                    ag.carry_wood -= 1;
                    ag.state = 3;
                    acted = true;
                } else if ag.carry_wood >= 2 {
                    if let Some(si) = near_bivouac_idx {
                        let st = &mut self.structs[si];
                        st.kind = 3;
                        st.fuel_or_hp = 1.0;
                        st.max_val = 1.0;
                        st.owner_seed = ag.name_seed;
                        st.owner_meta = ag.owner_meta();
                        st.built_year = self.year;
                        st.owner_age = ag.age_years;
                        ag.carry_wood -= 2;
                        ag.has_home = true;
                        ag.home_x = st.x;
                        ag.home_y = st.y;
                        ag.state = 3;
                        if !self.islands[iid].first_hut_logged {
                            self.islands[iid].first_hut_logged = true;
                            chronicle_queue.push((ag.island_id, 4, ag.id, ag.name_seed, ag.age_years, 0));
                        }
                        if is_focused {
                            focus_ev_add |= FEV_BUILT_HUT;
                        }
                        acted = true;
                    } else if island_huts[iid] >= 2
                        && island_stores[iid] == 0
                        && new_stores.iter().all(|s| s.2 != ag.island_id)
                        && self.structs.len() + new_fires.len() + new_bivouacs.len() + new_stores.len() < MAX_STRUCTS
                        && has_any_fire
                        && min_fire_dist <= 6.5
                        && self.elev[ci] >= 0.18
                    {
                        new_stores.push((ag.x, ag.y, ag.island_id, ag.name_seed, ag.owner_meta(), ag.age_years));
                        island_stores[iid] += 1;
                        ag.carry_wood -= 2;
                        ag.state = 3;
                        if is_focused {
                            focus_ev_add |= FEV_BUILT_HUT;
                        }
                        acted = true;
                    } else {
                        let desired_huts = (1 + island_pop[iid] / 4).min(12);
                        let pending_huts = new_bivouacs.iter().filter(|b| b.2 == ag.island_id).count() as u32;
                        let crowded_shelter = min_shelter_dist < 3.0
                            || new_bivouacs.iter().any(|b| {
                                b.2 == ag.island_id && b.0.abs_diff(ag.x) + b.1.abs_diff(ag.y) < 3
                            });
                        if island_huts[iid] + pending_huts < desired_huts
                            && !crowded_shelter
                            && self.elev[ci] >= 0.18
                            && self.structs.len() + new_fires.len() + new_bivouacs.len() + new_stores.len() < MAX_STRUCTS
                        {
                            new_bivouacs.push((ag.x, ag.y, ag.island_id, ag.name_seed, ag.owner_meta(), ag.age_years));
                            ag.carry_wood -= 2;
                            ag.has_home = true;
                            ag.home_x = ag.x;
                            ag.home_y = ag.y;
                            ag.state = 3;
                            if is_focused {
                                focus_ev_add |= FEV_BUILT_BIVOUAC;
                            }
                            acted = true;
                        }
                    }
                }
            }

            // 3. Implicit cohabitation & organic 3-season pregnancy (ZERO RPG romance/fertility gauges)
            if ag.partner_id == 0 && stage >= 3 && ag.age_years >= 16.0 && ag.age_years <= 48.0 && ag.grief_ticks == 0 {
                let mut best_cand: Option<(AgentSnap, usize)> = None;
                for sn in &snaps {
                    if sn.id == ag.id
                        || sn.island_id != ag.island_id
                        || sn.sex == ag.sex
                        || sn.partner_id != 0
                        || sn.stage < 3
                        || sn.age_years < 16.0
                        || sn.age_years > 48.0
                        || sn.id == ag.parent_id
                        || sn.parent_id == ag.id
                    {
                        continue;
                    }
                    let d = sn.x.abs_diff(ag.x) + sn.y.abs_diff(ag.y);
                    if d <= 5 {
                        if best_cand.map(|(_, bd)| d < bd).unwrap_or(true) {
                            best_cand = Some((*sn, d));
                        }
                    }
                }
                if let Some((cand, _)) = best_cand {
                    let warm_bonus = if near_lit_fire || near_shelter { 1.45 } else { 0.85 };
                    let fed_bonus = if ag.satiety > 0.48 && ag.hydration > 0.45 { 1.25 } else { 0.45 };
                    if ag.cohabit_target_id == cand.id {
                        ag.cohabit_score += 0.052 * warm_bonus * fed_bonus;
                    } else {
                        ag.cohabit_target_id = cand.id;
                        ag.cohabit_score = 0.06;
                    }
                    if ag.cohabit_score >= 1.0 {
                        new_partners.push((ag.id, cand.id));
                        ag.cohabit_score = 0.0;
                        if is_focused {
                            focus_ev_add |= FEV_COHABIT_FORMED;
                        }
                    }
                } else {
                    ag.cohabit_score = (ag.cohabit_score - 0.004).max(0.0);
                }
            }

            // Pregnancy progression & birth (female only, partnered, ~3 seasons = 180 ticks)
            let soft_island_cap = ((isl_land / 14).clamp(18, 92)) as u32;
            if ag.sex == 0 && stage >= 3 && ag.age_years >= 17.0 && ag.age_years <= 41.0 {
                if ag.pregnant_ticks > 0 {
                    ag.pregnant_ticks = ag.pregnant_ticks.saturating_add(1);
                    let shared_blood = partner_snap
                        .map(|ps| (ag.lineage_bits & ps.lineage_bits).count_ones())
                        .unwrap_or(0);
                    let fragility = (shared_blood as f64) * 0.00055;
                    let stress = if ag.satiety < 0.20 || ag.warmth < 0.18 || ag.health_state == 2 {
                        0.0045
                    } else {
                        0.0
                    };
                    if stress + fragility > 0.0 && self.evo_rng.next_f64() < stress + fragility {
                        ag.pregnant_ticks = 0;
                        ag.postpartum_ticks = 90;
                    } else if ag.pregnant_ticks >= 180 {
                        ag.pregnant_ticks = 0;
                        ag.postpartum_ticks = 200;
                        let total_pending = self.agents.len() + births.len();
                        if total_pending < MAX_POP {
                            let child_id = self.next_agent_id;
                            self.next_agent_id += 1;
                            let p_bits = partner_snap.map(|p| p.lineage_bits).unwrap_or(0);
                            let p_gen = partner_snap.map(|p| p.age_years as u32).unwrap_or(0);
                            let _ = p_gen;
                            let child_sex = (self.evo_rng.next_u32() & 1) as u8;
                            let child_seed = (self.evo_rng.next_u32() & 0x00FF_FFFF).max(1);
                            let child_dialect = (0.55 * ag.dialect + 0.45 * isl_dialect
                                + self.evo_rng.range_f64(-0.08, 0.08) as f32)
                                .clamp(-1.0, 1.0);
                            let kin_pen = (ag.lineage_bits & p_bits).count_ones() as f32 * 0.08;
                            let child_imm = (self.evo_rng.range_f64(0.32, 0.72) as f32 - kin_pen).clamp(0.18, 0.80);
                            let next_gen = ag.gen + 1;
                            births.push(Castaway {
                                id: child_id,
                                name_seed: child_seed,
                                island_id: ag.island_id,
                                parent_id: ag.id,
                                partner_id: 0,
                                cohabit_target_id: 0,
                                cohabit_score: 0.0,
                                lineage_bits: ag.lineage_bits | p_bits,
                                gen: next_gen,
                                sex: child_sex,
                                age_years: 0.0,
                                x: ag.x,
                                y: ag.y,
                                fx: ag.fx,
                                fy: ag.fy,
                                home_x: if ag.has_home { ag.home_x } else { ag.x },
                                home_y: if ag.has_home { ag.home_y } else { ag.y },
                                has_home: ag.has_home,
                                satiety: 0.82,
                                hydration: 0.84,
                                warmth: ag.warmth.max(0.65),
                                energy: 0.88,
                                gut_tone: 0.08,
                                hunger_ticks: 0,
                                thirst_ticks: 0,
                                cold_ticks: 0,
                                grief_ticks: 0,
                                health_state: 0,
                                disease_ticks: 0,
                                immunity_base: child_imm,
                                acquired_immunity: 0.0,
                                pregnant_ticks: 0,
                                postpartum_ticks: 0,
                                carry_wood: 0,
                                carry_herb: 0,
                                carry_food: 0.0,
                                last_meal_kind: 0,
                                state: 4,
                                dialect: child_dialect,
                                crowd_pref: self.evo_rng.range_f64(-0.35, 0.55) as f32,
                                bravery: self.evo_rng.range_f64(0.15, 0.85) as f32,
                                dir_hint: 1,
                                dir_x: 1.0,
                                walk_phase: 0.0,
                                boarding_raft_id: 0,
                            });
                            if !self.islands[iid].first_birth_logged {
                                self.islands[iid].first_birth_logged = true;
                                chronicle_queue.push((ag.island_id, 3, child_id, child_seed, 0.0, next_gen));
                            }
                            if is_focused {
                                focus_ev_add |= FEV_BIRTH_GIVEN;
                            }
                        }
                    }
                } else if ag.postpartum_ticks == 0
                    && ag.health_state != 2
                    && ag.satiety > 0.52
                    && ag.hydration > 0.48
                    && ag.warmth > 0.40
                    && island_pop[iid] < soft_island_cap
                    && self.agents.len() + births.len() < MAX_POP
                {
                    if let Some(ps) = partner_snap {
                        if ps.x.abs_diff(ag.x) + ps.y.abs_diff(ag.y) <= 6 {
                            let shelter_mul = if has_any_shelter { 1.40 } else { 0.78 };
                            let fire_mul = if near_lit_fire { 1.25 } else { 0.80 };
                            let p_start = 0.0056 * shelter_mul * fire_mul;
                            if self.evo_rng.next_f64() < p_start {
                                ag.pregnant_ticks = 1;
                                if is_focused {
                                    focus_ev_add |= FEV_PREGNANT_START;
                                }
                            }
                        }
                    }
                }
            }

            // 4. Health, fever & herbal recovery
            let crowd = self.occ_scratch[ci];
            let immune = (ag.immunity_base + ag.acquired_immunity).clamp(0.15, 0.95);
            match ag.health_state {
                0 => {
                    let exposure = (if ag.warmth < 0.30 { 0.0085 } else { 0.0 })
                        + (if ag.satiety < 0.30 { 0.0065 } else { 0.0 })
                        + (if ag.hydration < 0.30 { 0.0065 } else { 0.0 })
                        + (if crowd >= 4 { 0.0022 } else { 0.0 })
                        + (if is_storm || in_typhoon { 0.0025 } else { 0.0 });
                    if exposure > 0.0 && self.agent_rng.next_f64() < exposure * (1.28 - immune * 0.70) as f64 {
                        ag.health_state = 1;
                        ag.disease_ticks = 0;
                    }
                }
                1 => {
                    ag.disease_ticks = ag.disease_ticks.saturating_add(1);
                    if ag.disease_ticks >= 18 {
                        ag.health_state = 2;
                        ag.disease_ticks = 0;
                        if is_focused {
                            focus_ev_add |= FEV_FEVER_ONSET;
                        }
                    }
                }
                2 => {
                    ag.disease_ticks = ag.disease_ticks.saturating_add(1);
                    let mut heal_p = 0.014 + if near_lit_fire || near_shelter { 0.016 } else { 0.0 };
                    if ag.carry_herb > 0 {
                        ag.carry_herb -= 1;
                        ag.last_meal_kind = 4;
                        heal_p += 0.26;
                    }
                    if ag.satiety > 0.55 && ag.hydration > 0.55 {
                        heal_p += 0.015;
                    }
                    if self.agent_rng.next_f64() < heal_p {
                        ag.health_state = 3;
                        ag.disease_ticks = 0;
                        ag.acquired_immunity = (ag.acquired_immunity + 0.14).min(0.45);
                        if is_focused {
                            focus_ev_add |= FEV_RECOVERED;
                        }
                    }
                }
                _ => {
                    ag.disease_ticks = ag.disease_ticks.saturating_add(1);
                    if ag.disease_ticks >= 32 {
                        ag.health_state = 0;
                        ag.disease_ticks = 0;
                    }
                }
            }

            // 5. Gut tone (Riverbed interior affective mood)
            let target_gut = ((ag.satiety - 0.5) * 0.55
                + (ag.hydration - 0.5) * 0.45
                + (ag.warmth - 0.5) * 0.40
                + if near_lit_fire { 0.16 } else { 0.0 }
                + if ag.grief_ticks > 0 { -0.38 } else { 0.0 }
                + if ag.health_state == 2 { -0.30 } else { 0.0 }
                + if ag.pregnant_ticks > 0 { 0.12 } else { 0.0 }
                + if is_storm { -0.18 } else { 0.0 }
                + (near_people as f32 - 2.0) * ag.crowd_pref * 0.06
                + srp_mood_axis * 0.12
                + srp_warmth_axis * 0.06)
                .clamp(-1.0, 1.0);
            ag.gut_tone += (target_gut - ag.gut_tone) * 0.08;

            // 6. Active-inference movement (island-confined)
            let move_skip = if ag.pregnant_ticks > 90 {
                self.tick % 2 == 0 && self.agent_rng.next_f64() < 0.45
            } else if ag.energy < 0.16 {
                ag.state = 4;
                true
            } else {
                false
            };

            if !move_skip {
                let mut goal_x = ag.fx;
                let mut goal_y = ag.fy;
                let mut has_goal = false;

                if let Some((bx, by)) = beast_flee_from {
                    goal_x = ag.fx + (ag.fx - bx) * 4.0;
                    goal_y = ag.fy + (ag.fy - by) * 4.0;
                    has_goal = true;
                } else if in_eruption {
                    let dx = ag.fx - isl_cx;
                    let dy = ag.fy - isl_cy;
                    let dl = (dx * dx + dy * dy).sqrt().max(0.1);
                    goal_x = ag.fx + (dx / dl) * 5.0;
                    goal_y = ag.fy + (dy / dl) * 5.0;
                    has_goal = true;
                } else if stage == 0 {
                    if let Some(ps) = parent_snap {
                        goal_x = ps.fx;
                        goal_y = ps.fy;
                        has_goal = true;
                    }
                } else if stage == 1 {
                    if let Some(ps) = parent_snap {
                        if ps.x.abs_diff(ag.x) + ps.y.abs_diff(ag.y) > 3 {
                            goal_x = ps.fx;
                            goal_y = ps.fy;
                            has_goal = true;
                        }
                    } else if has_any_fire {
                        goal_x = any_fire_x;
                        goal_y = any_fire_y;
                        has_goal = true;
                    }
                } else if ag.hydration < 0.50 {
                    goal_x = self.islands[iid].spring_x as f32;
                    goal_y = self.islands[iid].spring_y as f32;
                    has_goal = true;
                } else if ag.warmth < 0.48 || ((is_storm || in_typhoon) && !near_shelter) {
                    if has_any_shelter && (is_storm || in_typhoon) {
                        goal_x = any_shelter_x;
                        goal_y = any_shelter_y;
                        has_goal = true;
                    } else if has_any_fire {
                        goal_x = any_fire_x;
                        goal_y = any_fire_y;
                        has_goal = true;
                    }
                } else if let Some(ps) = partner_snap.filter(|p| p.pregnant) {
                    if ps.x.abs_diff(ag.x) + ps.y.abs_diff(ag.y) > 3 {
                        goal_x = ps.fx;
                        goal_y = ps.fy;
                        has_goal = true;
                    }
                } else if ag.satiety < 0.58 {
                    // Search nearby local patch (fruit/flotsam/coast fish)
                    let mut best_food_sc = -1.0_f32;
                    for oy in -5isize..=5 {
                        for ox in -5isize..=5 {
                            let tx = (ag.x as isize + ox).clamp(1, n as isize - 2) as usize;
                            let ty = (ag.y as isize + oy).clamp(1, n as isize - 2) as usize;
                            let tci = ty * n + tx;
                            if self.island_map[tci] != ag.island_id as i8 {
                                continue;
                            }
                            let dist = ((ox * ox + oy * oy) as f32).sqrt().max(0.8);
                            let sc = self.fruit[tci] / (dist * 0.45 + 0.55);
                            if sc > best_food_sc {
                                best_food_sc = sc;
                                goal_x = tx as f32;
                                goal_y = ty as f32;
                                has_goal = best_food_sc > 0.14;
                            }
                        }
                    }
                    // Also check flotsam & prey on same island
                    if !has_goal {
                        for fl in &self.flotsam {
                            if fl.island_id == ag.island_id {
                                goal_x = fl.x as f32;
                                goal_y = fl.y as f32;
                                has_goal = true;
                                break;
                            }
                        }
                    }
                    if !has_goal && stage >= 3 {
                        for wl in &self.wildlife {
                            if wl.island_id == ag.island_id && wl.kind == 0 {
                                goal_x = wl.fx;
                                goal_y = wl.fy;
                                has_goal = true;
                                break;
                            }
                        }
                    }
                    if !has_goal {
                        // Head toward shoreline for fish
                        let dx = ag.fx - isl_cx;
                        let dy = ag.fy - isl_cy;
                        let dl = (dx * dx + dy * dy).sqrt().max(0.1);
                        goal_x = ag.fx + (dx / dl) * 4.0;
                        goal_y = ag.fy + (dy / dl) * 4.0;
                        has_goal = true;
                    }
                } else if ag.energy < 0.34 {
                    ag.state = 4;
                    if has_any_shelter {
                        goal_x = any_shelter_x;
                        goal_y = any_shelter_y;
                        has_goal = true;
                    } else if has_any_fire {
                        goal_x = any_fire_x;
                        goal_y = any_fire_y;
                        has_goal = true;
                    }
                } else if has_any_fire && ag.partner_id == 0 && self.agent_rng.next_f64() < 0.35 {
                    // Social hearth pull encourages organic cohabitation
                    goal_x = any_fire_x;
                    goal_y = any_fire_y;
                    has_goal = true;
                } else if is_focused && self.focus_bias_scent > 0.08 && has_any_fire {
                    goal_x = any_fire_x;
                    goal_y = any_fire_y;
                    has_goal = true;
                }

                // Step to best valid neighboring land tile on the same island
                let dirs: [(isize, isize); 5] = [(0, 0), (1, 0), (-1, 0), (0, 1), (0, -1)];
                let mut best_nx = ag.x;
                let mut best_ny = ag.y;
                let mut best_sc = -999.0_f32;
                for &(dx, dy) in &dirs {
                    let nx = (ag.x as isize + dx).clamp(1, n as isize - 2) as usize;
                    let ny = (ag.y as isize + dy).clamp(1, n as isize - 2) as usize;
                    let nci = ny * n + nx;
                    if self.island_map[nci] != ag.island_id as i8 || self.elev[nci] < 0.14 {
                        continue;
                    }
                    let mut sc = self.agent_rng.next_f64() as f32 * 0.48;
                    if has_goal {
                        let d_now = ((ag.x as f32 - goal_x).powi(2) + (ag.y as f32 - goal_y).powi(2)).sqrt();
                        let d_new = ((nx as f32 - goal_x).powi(2) + (ny as f32 - goal_y).powi(2)).sqrt();
                        sc += (d_now - d_new) * 0.85;
                    } else if stage >= 2 {
                        // Gentle roaming along island with mild fruit/freshwater curiosity
                        sc += self.fruit[nci] * 0.25 + self.freshwater[nci] * 0.12;
                        if dx == 0 && dy == 0 {
                            sc -= 0.18;
                        }
                    }
                    if dx != 0 || dy != 0 {
                        sc -= (self.occ_scratch[nci] as f32) * (0.14 - ag.crowd_pref * 0.08);
                    }
                    if stage == 0 {
                        if let Some(ps) = parent_snap {
                            let dp = nx.abs_diff(ps.x) + ny.abs_diff(ps.y);
                            if dp > 1 {
                                sc -= 10.0;
                            }
                        }
                    } else if stage == 1 {
                        if let Some(ps) = parent_snap {
                            let dp = nx.abs_diff(ps.x) + ny.abs_diff(ps.y);
                            if dp > 4 {
                                sc -= 6.0;
                            }
                        }
                    }
                    if sc > best_sc {
                        best_sc = sc;
                        best_nx = nx;
                        best_ny = ny;
                    }
                }
                if best_nx != ag.x || best_ny != ag.y {
                    if best_nx != ag.x {
                        ag.dir_x = (best_nx as f32 - ag.x as f32).signum();
                    }
                    if ag.x < n && ag.y < n && self.occ_scratch[ci] > 0 {
                        self.occ_scratch[ci] -= 1;
                    }
                    ag.x = best_nx;
                    ag.y = best_ny;
                    let nci = ag.y * n + ag.x;
                    self.occ_scratch[nci] = self.occ_scratch[nci].saturating_add(1);
                    if !acted && ag.state != 5 && ag.state != 4 {
                        ag.state = 0;
                    }
                } else if ag.energy > 0.72 && ag.state == 4 {
                    ag.state = 0;
                }
            }

            ag.fx += (ag.x as f32 - ag.fx) * 0.42;
            ag.fy += (ag.y as f32 - ag.fy) * 0.42;

            // 7. Stress accumulators & mortality check (cause: 1=age, 2=hunger, 3=thirst, 4=cold, 5=fever, 6=beast)
            if ag.satiety <= 0.04 { ag.hunger_ticks = ag.hunger_ticks.saturating_add(1); } else { ag.hunger_ticks = ag.hunger_ticks.saturating_sub(2); }
            if ag.hydration <= 0.04 { ag.thirst_ticks = ag.thirst_ticks.saturating_add(1); } else { ag.thirst_ticks = ag.thirst_ticks.saturating_sub(2); }
            if ag.warmth <= 0.14 { ag.cold_ticks = ag.cold_ticks.saturating_add(1); } else { ag.cold_ticks = ag.cold_ticks.saturating_sub(2); }

            let already_dead = death_causes.iter().any(|&(di, _)| di == idx);
            if !already_dead {
                let mut cause = 0u8;
                if ag.hunger_ticks >= 96 {
                    cause = 2;
                } else if ag.thirst_ticks >= 78 {
                    cause = 3;
                } else if ag.cold_ticks >= 104 {
                    cause = 4;
                } else if ag.health_state == 2 && ag.disease_ticks >= 88 {
                    let sev = if stage == 0 || ag.age_years > 62.0 { 0.09 } else { 0.025 };
                    if self.agent_rng.next_f64() < sev {
                        cause = 5;
                    }
                } else if ag.age_years > 55.0 {
                    let excess = ag.age_years - 55.0;
                    let p_age = (0.00045 * (1.0 + excess * 0.19) * (1.0 + excess * 0.06)
                        * (0.85 + isl_cold * 0.25)) as f64;
                    if self.agent_rng.next_f64() < p_age.min(0.08) {
                        cause = 1;
                    }
                }
                if cause != 0 {
                    death_causes.push((idx, cause));
                }
            }

            self.agents[idx] = ag;
        }

        // Apply flotsam pickups & prey hunts (reverse sort indices for safe swap_remove)
        remove_flotsam.sort_unstable();
        remove_flotsam.dedup();
        for fi in remove_flotsam.into_iter().rev() {
            if fi < self.flotsam.len() {
                self.flotsam.swap_remove(fi);
            }
        }
        remove_wildlife.sort_unstable();
        remove_wildlife.dedup();
        for wi in remove_wildlife.into_iter().rev() {
            if wi < self.wildlife.len() {
                self.wildlife.swap_remove(wi);
            }
        }

        // Spawn newly built structures with v0.3 legacy owner metadata
        let cur_year = self.year;
        for (x, y, isl_id, owner_seed, owner_meta, owner_age) in new_fires {
            if self.structs.len() < MAX_STRUCTS {
                self.structs.push(DriftStruct {
                    x,
                    y,
                    island_id: isl_id,
                    kind: 1,
                    fuel_or_hp: 1.0,
                    max_val: 1.0,
                    extra: 1,
                    age_years: 0.0,
                    owner_seed,
                    owner_meta,
                    built_year: cur_year,
                    owner_age,
                });
            }
        }
        for (x, y, isl_id, owner_seed, owner_meta, owner_age) in new_bivouacs {
            if self.structs.len() < MAX_STRUCTS {
                self.structs.push(DriftStruct {
                    x,
                    y,
                    island_id: isl_id,
                    kind: 2,
                    fuel_or_hp: 1.0,
                    max_val: 1.0,
                    extra: 0,
                    age_years: 0.0,
                    owner_seed,
                    owner_meta,
                    built_year: cur_year,
                    owner_age,
                });
            }
        }
        for (x, y, isl_id, owner_seed, owner_meta, owner_age) in new_stores {
            if self.structs.len() < MAX_STRUCTS {
                self.structs.push(DriftStruct {
                    x,
                    y,
                    island_id: isl_id,
                    kind: 4,
                    fuel_or_hp: 1.0,
                    max_val: 1.0,
                    extra: 0,
                    age_years: 0.0,
                    owner_seed,
                    owner_meta,
                    built_year: cur_year,
                    owner_age,
                });
            }
        }

        // Link newly cohabiting pairs mutually
        for (a_id, b_id) in new_partners {
            let mut a_pos = None;
            let mut b_pos = None;
            for ag in &self.agents {
                if ag.id == a_id && ag.partner_id == 0 {
                    a_pos = Some((ag.x, ag.y, ag.has_home, ag.home_x, ag.home_y));
                }
                if ag.id == b_id && ag.partner_id == 0 {
                    b_pos = Some((ag.x, ag.y, ag.has_home, ag.home_x, ag.home_y));
                }
            }
            if let (Some(ap), Some(bp)) = (a_pos, b_pos) {
                let hx = if ap.2 { ap.3 } else if bp.2 { bp.3 } else { ap.0 };
                let hy = if ap.2 { ap.4 } else if bp.2 { bp.4 } else { ap.1 };
                for ag in &mut self.agents {
                    if ag.id == a_id {
                        ag.partner_id = b_id;
                        ag.home_x = hx;
                        ag.home_y = hy;
                        ag.has_home = ap.2 || bp.2;
                    } else if ag.id == b_id {
                        ag.partner_id = a_id;
                        ag.home_x = hx;
                        ag.home_y = hy;
                        ag.has_home = ap.2 || bp.2;
                    }
                }
            }
        }

        // Add births
        for baby in births {
            if self.agents.len() < MAX_POP {
                self.total_births += 1;
                self.agents.push(baby);
            }
        }

        // Process deaths, stone cairn graves, grief, and focus lineage inheritance
        death_causes.sort_unstable_by_key(|&(i, _)| i);
        death_causes.dedup_by_key(|e| e.0);
        if !death_causes.is_empty() {
            let mut dead_ids: Vec<(u32, u8, usize, usize, u8, u32, f32, u8)> = Vec::new();
            for &(di, cause) in &death_causes {
                let ag = &self.agents[di];
                dead_ids.push((ag.id, ag.island_id, ag.x, ag.y, cause, ag.name_seed, ag.age_years, ag.owner_meta()));
            }

            // Record graves & last survivor metadata
            for &(_, isl_id, gx, gy, cause, ns, age, meta) in &dead_ids {
                self.total_deaths += 1;
                let iid = isl_id as usize;
                if iid < self.island_count {
                    self.islands[iid].last_survivor_name_seed = ns;
                    self.islands[iid].last_survivor_age = age;
                }
                self.last_survivor_name_seed = ns;
                self.last_survivor_age = age;
                self.last_survivor_island = isl_id;

                if self.structs.len() < MAX_STRUCTS && self.total_graves < MAX_GRAVES as u32 {
                    self.structs.push(DriftStruct {
                        x: gx,
                        y: gy,
                        island_id: isl_id,
                        kind: 5,
                        fuel_or_hp: 1.0,
                        max_val: 1.0,
                        extra: cause as u32,
                        age_years: 0.0,
                        owner_seed: ns,
                        owner_meta: meta,
                        built_year: cur_year,
                        owner_age: age,
                    });
                    self.total_graves += 1;
                }
            }

            // Remove dead agents
            for &(di, _) in death_causes.iter().rev() {
                self.agents.remove(di);
            }

            // Clear partner link & set grief on survivors
            for &(dead_id, _, _, _, _, _, _, _) in &dead_ids {
                for ag in &mut self.agents {
                    if ag.partner_id == dead_id {
                        ag.partner_id = 0;
                        ag.grief_ticks = 140;
                        if ag.id == self.focused_agent_id {
                            focus_ev_add |= FEV_PARTNER_DIED;
                        }
                    }
                }
            }

            // Smooth lineage handoff if focused resident passed away
            for &(dead_id, isl_id, dx, dy, cause, ns, _, _) in &dead_ids {
                if dead_id == self.focused_agent_id {
                    self.focus_ancestor_cause = cause;
                    self.focus_ancestor_name_seed = ns;
                    self.focus_last_x = dx;
                    self.focus_last_y = dy;
                    let mut next_id = 0u32;
                    // Prefer living child, else nearest living resident on same island
                    if let Some(child) = self.agents.iter().find(|a| a.parent_id == dead_id) {
                        next_id = child.id;
                    } else if let Some(same_isl) = self
                        .agents
                        .iter()
                        .filter(|a| a.island_id == isl_id)
                        .min_by_key(|a| a.x.abs_diff(dx) + a.y.abs_diff(dy))
                    {
                        next_id = same_isl.id;
                    }
                    self.focused_agent_id = next_id;
                    if next_id != 0 {
                        self.focus_gen_hops = self.focus_gen_hops.saturating_add(1);
                    }
                }
            }
        }

        // Push chronicle entries queued during agent pass
        for (isl_id, kind, actor_id, actor_ns, actor_age, extra) in chronicle_queue {
            self.push_chronicle(isl_id, kind, actor_id, actor_ns, actor_age, extra);
        }

        if focus_ev_add != 0 {
            self.focus_events |= focus_ev_add;
        }
    }
}
