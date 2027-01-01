use super::*;

impl DriftWorld {
    /// Finds a beach tile on `isl_id` facing toward `(tx, ty)`.
    fn facing_beach(&self, isl_id: u8, tx: f32, ty: f32) -> (usize, usize) {
        let isl = &self.islands[isl_id as usize];
        let dx = tx - isl.cx;
        let dy = ty - isl.cy;
        let base_ang = dy.atan2(dx);
        let n = self.n;
        let offsets = [0.0f32, 0.25, -0.25, 0.52, -0.52, 0.85, -0.85];
        for &oa in &offsets {
            let ang = base_ang + oa;
            for step in 0..16 {
                let rr = isl.radius * (1.08 - (step as f32) * 0.045);
                let px = (isl.cx + ang.cos() * rr).round().clamp(1.0, (n - 2) as f32) as usize;
                let py = (isl.cy + ang.sin() * rr).round().clamp(1.0, (n - 2) as f32) as usize;
                let ci = py * n + px;
                if self.island_map[ci] == isl_id as i8 && self.elev[ci] >= 0.14 && self.elev[ci] < 0.34 {
                    return (px, py);
                }
            }
        }
        (isl.spring_x, isl.spring_y)
    }

    /// Deterministically launches a wooden sailing raft carrying 2 eligible young adults
    /// from `origin` to `target` (leaving at least 3 castaways behind on `origin`).
    pub fn launch_raft_between(&mut self, origin: u8, target: u8) -> bool {
        let oi = origin as usize;
        let ti = target as usize;
        if oi >= self.island_count || ti >= self.island_count || oi == ti {
            return false;
        }
        if self.rafts.len() >= MAX_RAFTS {
            return false;
        }

        let on_origin: usize = self
            .agents
            .iter()
            .filter(|a| a.island_id == origin && a.boarding_raft_id == 0)
            .count();
        if on_origin < 5 {
            return false;
        }

        let eligible: Vec<usize> = self
            .agents
            .iter()
            .enumerate()
            .filter(|(_, a)| {
                a.island_id == origin
                    && a.boarding_raft_id == 0
                    && a.stage() == 3
                    && a.age_years >= 17.0
                    && a.age_years <= 40.0
                    && a.pregnant_ticks == 0
                    && a.health_state != 2
            })
            .map(|(idx, _)| idx)
            .collect();
        if eligible.len() < 2 {
            return false;
        }

        // Prefer a cohabiting partner pair so newly founded colonies can grow naturally
        let mut chosen: Option<(usize, usize)> = None;
        'pair_search: for &a_idx in &eligible {
            let a = &self.agents[a_idx];
            if a.partner_id != 0 {
                for &b_idx in &eligible {
                    if b_idx != a_idx && self.agents[b_idx].id == a.partner_id {
                        chosen = Some((a_idx, b_idx));
                        break 'pair_search;
                    }
                }
            }
        }
        let (idx_a, idx_b) = chosen.unwrap_or_else(|| {
            // Otherwise prefer opposite-sex pair if available
            let a_idx = eligible[0];
            let a_sex = self.agents[a_idx].sex;
            let b_idx = eligible
                .iter()
                .copied()
                .find(|&bi| bi != a_idx && self.agents[bi].sex != a_sex)
                .unwrap_or(eligible[1]);
            (a_idx, b_idx)
        });

        let (tcx, tcy) = (self.islands[ti].cx, self.islands[ti].cy);
        let (ocx, ocy) = (self.islands[oi].cx, self.islands[oi].cy);
        let (ox, oy) = self.facing_beach(origin, tcx, tcy);
        let (tx, ty) = self.facing_beach(target, ocx, ocy);

        let raft_id = self.next_raft_id;
        self.next_raft_id = self.next_raft_id.saturating_add(1);
        let lead_id = self.agents[idx_a].id;
        let lead_seed = self.agents[idx_a].name_seed;
        let lead_age = self.agents[idx_a].age_years;
        let crew_ids = [lead_id, self.agents[idx_b].id, 0];
        let heading = ((ty as f32) - (oy as f32)).atan2((tx as f32) - (ox as f32));
        let sail_hue = self.islands[oi].sail_hue;

        self.agents[idx_a].boarding_raft_id = raft_id;
        self.agents[idx_b].boarding_raft_id = raft_id;
        self.agents[idx_a].fx = ox as f32;
        self.agents[idx_a].fy = oy as f32;
        self.agents[idx_b].fx = ox as f32;
        self.agents[idx_b].fy = oy as f32;
        self.agents[idx_a].satiety = self.agents[idx_a].satiety.max(0.75);
        self.agents[idx_b].satiety = self.agents[idx_b].satiety.max(0.75);
        self.agents[idx_a].hydration = self.agents[idx_a].hydration.max(0.78);
        self.agents[idx_b].hydration = self.agents[idx_b].hydration.max(0.78);

        self.rafts.push(Raft {
            id: raft_id,
            origin_island: origin,
            target_island: target,
            fx: ox as f32,
            fy: oy as f32,
            target_x: tx as f32,
            target_y: ty as f32,
            heading,
            progress: 0.0,
            speed: 0.40,
            hp: 1.0,
            sail_hue,
            wake_phase: 0.0,
            crew_ids,
            crew_count: 2,
        });

        self.islands[oi].raft_cooldown = 220;
        self.islands[oi].voyages_launched = self.islands[oi].voyages_launched.saturating_add(1);
        self.total_voyages = self.total_voyages.saturating_add(1);
        self.push_chronicle(origin, 10, lead_id, lead_seed, lead_age, target as u32);

        if self.focused_agent_id != 0 {
            if crew_ids[0] == self.focused_agent_id || crew_ids[1] == self.focused_agent_id {
                self.focus_events |= FEV_VOYAGE_SAIL;
            } else if let Some(fa) = self.agents.iter().find(|a| a.id == self.focused_agent_id) {
                if fa.island_id == origin {
                    self.focus_events |= FEV_SAW_RAFT;
                }
            }
        }
        true
    }

    pub(super) fn step_voyages(&mut self) {
        // 1. Cooldowns & autonomous raft launching
        for i in 0..self.island_count {
            self.islands[i].raft_cooldown = self.islands[i].raft_cooldown.saturating_sub(1);
        }

        if self.island_count >= 2 && self.rafts.len() < MAX_RAFTS && self.disaster.is_none() && self.weather_kind != 3 {
            let mut launch_pair: Option<(u8, u8)> = None;
            for i in 0..self.island_count {
                let isl = &self.islands[i];
                if isl.raft_cooldown > 0 {
                    continue;
                }
                let eligible_isl = (isl.pop >= 7 && isl.huts >= 2)
                    || (isl.foreign_wreck_logged && isl.pop >= 5 && isl.huts >= 1);
                if !eligible_isl {
                    continue;
                }
                let p_launch = if isl.pop >= 12 { 0.0085 } else { 0.0045 };
                if self.evo_rng.next_f64() >= p_launch {
                    continue;
                }

                // Destination priority: extinct island -> uncontacted island -> lowest-pop other island
                let mask = isl.contacts_mask;
                let mut best_t: Option<usize> = None;
                let mut best_score = i32::MIN;
                for t in 0..self.island_count {
                    if t == i {
                        continue;
                    }
                    let tgt = &self.islands[t];
                    let score = if tgt.pop == 0 && tgt.peak_pop > 0 {
                        1000
                    } else if (mask & (1u8 << t)) == 0 {
                        500 - (tgt.pop as i32)
                    } else {
                        100 - (tgt.pop as i32)
                    };
                    if score > best_score {
                        best_score = score;
                        best_t = Some(t);
                    }
                }
                if let Some(t) = best_t {
                    launch_pair = Some((i as u8, t as u8));
                    break;
                }
            }
            if let Some((orig, tgt)) = launch_pair {
                self.launch_raft_between(orig, tgt);
            }
        }

        // 2. Transit & landfall
        let slow_mul = if self.disaster.is_some() || self.weather_kind == 3 {
            0.5
        } else {
            1.0
        };
        let mut arrived_indices: Vec<usize> = Vec::new();
        let mut chronicle_queue: Vec<(u8, u8, u32, u32, f32, u32)> = Vec::new();
        let mut focus_ev_add: u32 = 0;

        for ri in 0..self.rafts.len() {
            let mut r = self.rafts[ri].clone();
            let dx = r.target_x - r.fx;
            let dy = r.target_y - r.fy;
            let dist = (dx * dx + dy * dy).sqrt();
            let step_dist = r.speed * slow_mul;
            r.wake_phase += 0.35;

            if dist <= 1.6 || dist <= step_dist {
                // Landfall!
                let orig = r.origin_island;
                let tgt = r.target_island;
                let tx = (r.target_x.round().clamp(1.0, (self.n - 2) as f32)) as usize;
                let ty = (r.target_y.round().clamp(1.0, (self.n - 2) as f32)) as usize;

                let mut lead_id = 0u32;
                let mut lead_seed = 0u32;
                let mut lead_age = 0.0f32;
                let mut focused_in_crew = false;
                let tgt_dialect = self.islands[tgt as usize].dialect_origin;

                for ci in 0..(r.crew_count as usize) {
                    let cid = r.crew_ids[ci];
                    if cid == 0 {
                        continue;
                    }
                    if let Some(ag) = self.agents.iter_mut().find(|a| a.id == cid) {
                        if lead_id == 0 {
                            lead_id = ag.id;
                            lead_seed = ag.name_seed;
                            lead_age = ag.age_years;
                        }
                        if ag.id == self.focused_agent_id {
                            focused_in_crew = true;
                        }
                        ag.island_id = tgt;
                        ag.boarding_raft_id = 0;
                        ag.x = tx;
                        ag.y = ty;
                        ag.fx = tx as f32;
                        ag.fy = ty as f32;
                        ag.has_home = false;
                        ag.carry_wood = (ag.carry_wood + 2).min(5);
                        ag.satiety = ag.satiety.max(0.68);
                        ag.hydration = ag.hydration.max(0.70);
                        ag.dialect = (ag.dialect * 0.65 + tgt_dialect * 0.35).clamp(-1.0, 1.0);
                    }
                }

                // Check target island live population (excluding newly landed crew)
                let existing_pop = self
                    .agents
                    .iter()
                    .filter(|a| {
                        a.island_id == tgt
                            && a.id != r.crew_ids[0]
                            && a.id != r.crew_ids[1]
                            && a.id != r.crew_ids[2]
                    })
                    .count();

                if existing_pop == 0 {
                    // Re-colonization of an abandoned / extinct island
                    self.islands[tgt as usize].extinct_logged = false;
                    self.total_recolonizations = self.total_recolonizations.saturating_add(1);
                    chronicle_queue.push((tgt, 12, lead_id, lead_seed, lead_age, orig as u32));
                    if focused_in_crew {
                        focus_ev_add |= FEV_RECOLONIZED;
                    }
                } else if (self.islands[orig as usize].contacts_mask & (1u8 << tgt)) == 0 {
                    // First Contact between two living islands!
                    self.islands[orig as usize].contacts_mask |= 1u8 << tgt;
                    self.islands[tgt as usize].contacts_mask |= 1u8 << orig;
                    self.total_first_contacts = self.total_first_contacts.saturating_add(1);
                    chronicle_queue.push((tgt, 11, lead_id, lead_seed, lead_age, orig as u32));
                    let focused_on_tgt = self
                        .agents
                        .iter()
                        .any(|a| a.id == self.focused_agent_id && a.island_id == tgt);
                    if focused_in_crew || focused_on_tgt {
                        focus_ev_add |= FEV_FIRST_CONTACT;
                    }
                }

                arrived_indices.push(ri);
            } else {
                r.heading = dy.atan2(dx);
                r.fx += (dx / dist) * step_dist;
                r.fy += (dy / dist) * step_dist;
                let total_span = ((self.islands[r.origin_island as usize].cx - r.target_x).powi(2)
                    + (self.islands[r.origin_island as usize].cy - r.target_y).powi(2))
                .sqrt()
                .max(1.0);
                r.progress = (1.0 - dist / total_span).clamp(0.0, 1.0);

                // Sync crew positions & gently replenish with packed travel rations
                for ci in 0..(r.crew_count as usize) {
                    let cid = r.crew_ids[ci];
                    if cid == 0 {
                        continue;
                    }
                    if let Some(ag) = self.agents.iter_mut().find(|a| a.id == cid) {
                        ag.fx = r.fx + (ci as f32 - 0.5) * 0.35;
                        ag.fy = r.fy;
                        ag.x = r.fx.round().clamp(1.0, (self.n - 2) as f32) as usize;
                        ag.y = r.fy.round().clamp(1.0, (self.n - 2) as f32) as usize;
                        ag.satiety = (ag.satiety + 0.01).min(0.85);
                        ag.hydration = (ag.hydration + 0.01).min(0.85);
                        ag.warmth = (ag.warmth + 0.008).min(0.82);
                        ag.energy = (ag.energy + 0.01).min(0.88);
                    }
                }
                self.rafts[ri] = r;
            }
        }

        for ri in arrived_indices.into_iter().rev() {
            self.rafts.remove(ri);
        }
        for (isl_id, kind, actor_id, actor_ns, actor_age, extra) in chronicle_queue {
            self.push_chronicle(isl_id, kind, actor_id, actor_ns, actor_age, extra);
        }
        if focus_ev_add != 0 {
            self.focus_events |= focus_ev_add;
        }
    }
}
