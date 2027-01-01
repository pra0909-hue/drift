//! DRIFT v0.1 — Autonomous Archipelago Castaway Survival Terrarium Core (pure Rust, zero deps).

pub mod guard;
pub mod rng;
pub mod srp;
pub mod wasm_ffi;
pub mod world;

#[cfg(test)]
mod tests {
    use crate::guard::InterventionError;
    use crate::world::{Disaster, DriftWorld, FEV_HEARD_VOICE, FEV_VORTEX_EVAP, MAX_ISLANDS};

    #[test]
    fn test_archipelago_count_and_separation() {
        let mut counts = std::collections::BTreeSet::new();
        for seed in 1u32..=24 {
            let w = DriftWorld::new(seed * 97, 192);
            assert!(
                (3..=MAX_ISLANDS).contains(&w.island_count),
                "island count {} out of 3..=5",
                w.island_count
            );
            counts.insert(w.island_count);
            for i in 0..w.island_count {
                assert!(w.islands[i].land_tiles > 120, "island {} too tiny", i);
                for j in (i + 1)..w.island_count {
                    let dx = w.islands[j].cx - w.islands[i].cx;
                    let dy = w.islands[j].cy - w.islands[i].cy;
                    let d = (dx * dx + dy * dy).sqrt();
                    assert!(
                        d > w.islands[i].radius + w.islands[j].radius + 16.0,
                        "seed {} islands {} and {} too close: {} <= {}",
                        seed,
                        i,
                        j,
                        d,
                        w.islands[i].radius + w.islands[j].radius + 16.0
                    );
                }
            }
        }
        assert!(counts.len() >= 2, "expected varied island counts across seeds");
    }

    #[test]
    fn test_founder_castaways_and_distinct_archetypes() {
        let w = DriftWorld::new(42, 192);
        let mut seen_arch = std::collections::BTreeSet::new();
        for i in 0..w.island_count {
            let isl = &w.islands[i];
            seen_arch.insert(isl.archetype);
            assert!(
                isl.pop == 4 || isl.pop == 6,
                "expected 2 or 3 founder pairs, got {} on island {}",
                isl.pop,
                i
            );
            let males = w.agents.iter().filter(|a| a.island_id == i as u8 && a.sex == 1).count();
            let females = w.agents.iter().filter(|a| a.island_id == i as u8 && a.sex == 0).count();
            assert_eq!(males, females, "founders should start as balanced M/F pairs");
            for ag in w.agents.iter().filter(|a| a.island_id == i as u8) {
                assert!((19.0..=27.0).contains(&ag.age_years));
                assert_eq!(ag.gen, 1);
                assert_eq!(ag.lineage_bits.count_ones(), 1);
            }
        }
        assert_eq!(seen_arch.len(), w.island_count, "each island should get a distinct archetype");
        assert!(w.chronicle.iter().any(|c| c.kind == 1), "drift arrival chronicle missing");
    }

    #[test]
    fn test_freshwater_flora_and_wildlife_seeded() {
        let w = DriftWorld::new(1337, 192);
        assert!(!w.wildlife.is_empty());
        assert!(!w.birds.is_empty());
        for i in 0..w.island_count {
            let isl = &w.islands[i];
            let sx = isl.spring_x;
            let sy = isl.spring_y;
            assert!(w.is_land(sx, sy), "spring must be on land");
            assert!(w.freshwater[sy * w.n + sx] > 0.70, "spring freshwater too low");
            let fruit_sum: f32 = (0..w.cells)
                .filter(|&ci| w.island_map[ci] == i as i8)
                .map(|ci| w.fruit[ci])
                .sum();
            assert!(fruit_sum > 20.0, "island {} lacks fruit flora", i);
        }
    }

    #[test]
    fn test_campfire_lighting_extinguish_and_relight() {
        let mut w = DriftWorld::new(7, 192);
        w.step_n(25);
        assert!(
            w.structs.iter().any(|s| s.kind == 1),
            "castaways should kindle at least one campfire quickly"
        );
        assert!(w.chronicle.iter().any(|c| c.kind == 2), "first fire chronicle expected");

        // Force storm extinguish on first fire
        let fire_pos = {
            let st = w.structs.iter_mut().find(|s| s.kind == 1).unwrap();
            st.extra = 0;
            st.fuel_or_hp = 0.0;
            (st.x, st.y, st.island_id)
        };
        // Give nearby castaways wood and place one next to the cold fire
        if let Some(ag) = w.agents.iter_mut().find(|a| a.island_id == fire_pos.2) {
            ag.x = fire_pos.0;
            ag.y = fire_pos.1;
            ag.fx = fire_pos.0 as f32;
            ag.fy = fire_pos.1 as f32;
            ag.carry_wood = 2;
        }
        w.step_n(6);
        let relit = w
            .structs
            .iter()
            .any(|s| s.kind == 1 && s.x == fire_pos.0 && s.y == fire_pos.1 && s.extra == 1);
        assert!(relit, "castaways should relight an extinguished campfire when carrying wood");
    }

    #[test]
    fn test_flotsam_washup_and_foreign_wreck_chronicle() {
        let mut w = DriftWorld::new(55, 192);
        w.weather_kind = 3; // storm accelerates beach flotsam
        w.step_n(220);
        assert!(
            !w.flotsam.is_empty() || w.chronicle.iter().any(|c| c.kind == 7),
            "expected storm flotsam wash-up"
        );
    }

    #[test]
    fn test_prey_permanent_extinction_when_zero() {
        let mut w = DriftWorld::new(99, 192);
        let target_isl = 0u8;
        assert!(w.islands[0].had_prey);
        w.wildlife.retain(|wl| !(wl.island_id == target_isl && wl.kind == 0));
        w.step_n(360);
        assert_eq!(w.islands[0].prey, 0, "extinct prey must never magically respawn");
        assert!(
            w.chronicle.iter().any(|c| c.kind == 5 && c.island_id == target_isl),
            "prey extinction chronicle expected"
        );
    }

    #[test]
    fn test_cohabitation_pregnancy_birth_and_infant_tether() {
        let mut w = DriftWorld::new(2027, 192);
        w.fast_forward_years(6);
        assert!(
            w.total_births >= 1,
            "expected organic cohabitation -> 180-tick pregnancy -> birth within 6 years, got {}",
            w.total_births
        );
        // Verify any living infant stays tightly tethered to parent
        for baby in w.agents.iter().filter(|a| a.stage() == 0) {
            if let Some(p) = w.agents.iter().find(|o| o.id == baby.parent_id) {
                let d = baby.x.abs_diff(p.x) + baby.y.abs_diff(p.y);
                assert!(d <= 2, "infant {} drifted too far from parent: d={}", baby.id, d);
            }
        }
    }

    #[test]
    fn test_death_cairn_grave_and_island_extinction_min_pop_zero() {
        let mut w = DriftWorld::new(888, 192);
        let target_isl = 0u8;
        for ag in w.agents.iter_mut().filter(|a| a.island_id == target_isl) {
            ag.hydration = 0.0;
            ag.thirst_ticks = 90;
        }
        for ci in 0..w.cells {
            if w.island_map[ci] == target_isl as i8 {
                w.freshwater[ci] = 0.0;
            }
        }
        w.step_n(4);
        assert_eq!(w.islands[0].pop, 0, "island must be allowed to reach min_pop = 0");
        assert!(w.total_graves >= 1, "stone cairn graves should remain after deaths");
        assert!(
            w.chronicle.iter().any(|c| c.kind == 8 && c.island_id == target_isl),
            "island extinction chronicle expected"
        );
    }

    #[test]
    fn test_disaster_p40_lock_and_srp_oov_isolation() {
        let mut w = DriftWorld::new(101, 192);
        let before_matrix = w.srp.state_matrix;
        let ep = (w.year as u64) * 4 + (w.season as u64);
        let oov_before = w.srp.oov_count;
        w.srp.record_event(ep, usize::MAX, true);
        assert_eq!(w.srp.state_matrix, before_matrix, "OOV must leave S_W bit-exact unchanged");
        assert_eq!(w.srp.oov_count, oov_before + 1);

        // P40 lockout during sovereign disaster
        w.disaster = Some(Disaster {
            kind: 1,
            island_id: 0,
            ticks_left: 20,
            total_ticks: 20,
        });
        let cx = w.islands[0].cx.round() as usize;
        let cy = w.islands[0].cy.round() as usize;
        let budget_before = w.pebble_budget;
        assert_eq!(
            w.apply_minimal_intervention(cx, cy, 1),
            InterventionError::SovereignLock
        );
        assert_eq!(w.pebble_budget, budget_before, "blocked intervention must not spend budget");
        assert_eq!(w.guard.blocked_interventions, 1);
    }

    #[test]
    fn test_focus_neighbor_pairing_normalizes_slot_a() {
        let mut w = DriftWorld::new(777, 192);
        let fid = w.focus_pick_interesting();
        assert!(fid != 0);
        let (isl, fx, fy) = {
            let f = w.agents.iter().find(|a| a.id == fid).unwrap();
            (f.island_id, f.x, f.y)
        };
        if let Some(other) = w.agents.iter_mut().find(|a| a.id != fid && a.island_id == isl) {
            other.x = fx;
            other.y = fy;
            other.fx = fx as f32;
            other.fy = fy as f32;
        }
        w.sync_render_buffers();
        assert_eq!(w.overheard_packed[0], 1.0, "overheard pair should be valid");
        assert_eq!(
            w.overheard_packed[3] as u32, fid,
            "focused castaway must be normalized into slot A"
        );
    }

    #[test]
    fn test_30_year_multi_seed_divergence() {
        let mut total_final = 0u32;
        let mut total_extinct_islands = 0u32;
        let mut max_isl_pop = 0u32;
        for seed in [11u32, 42, 314, 1234] {
            let mut w = DriftWorld::new(seed, 192);
            w.fast_forward_years(30);
            let mut line = String::new();
            for i in 0..w.island_count {
                let isl = &w.islands[i];
                max_isl_pop = max_isl_pop.max(isl.pop);
                if isl.pop == 0 {
                    total_extinct_islands += 1;
                }
                line.push_str(&format!(
                    "[arch={} pop={}/pk{} fire={} hut={} prey={}] ",
                    isl.archetype, isl.pop, isl.peak_pop, isl.fires_lit, isl.huts, isl.prey
                ));
            }
            println!(
                "seed={} Y{} total={} births={} deaths={} graves={} {}",
                seed,
                w.year,
                w.agents.len(),
                w.total_births,
                w.total_deaths,
                w.total_graves,
                line
            );
            total_final += w.agents.len() as u32;
        }
        assert!(total_final > 20, "archipelagos collapsed too universally: total_final={}", total_final);
        assert!(max_isl_pop >= 10, "expected thriving island growth, max_isl_pop={}", max_isl_pop);
        println!(
            "30yr summary: total_final={} max_isl_pop={} extinct_islands={}",
            total_final, max_isl_pop, total_extinct_islands
        );
    }

    #[test]
    fn test_realtime_voice_vortex_evaporation() {
        let mut w = DriftWorld::new(303, 192);
        let fid = w.focus_pick_interesting();
        assert!(fid != 0);
        w.focus_receive_voice(0.6);
        assert!(w.focus_vortex_ttl > 26.0);
        assert_ne!(w.focus_events & FEV_HEARD_VOICE, 0);
        for _ in 0..60 {
            w.step_realtime(0.5, 0.0);
        }
        assert_eq!(w.focus_vortex_ttl, 0.0, "voice vortex must evaporate cleanly after 27s");
        assert_ne!(w.focus_events & FEV_VORTEX_EVAP, 0);
    }

    #[test]
    fn test_raft_voyage_and_first_contact() {
        let mut w = DriftWorld::new(42, 192);
        assert!(w.island_count >= 2);
        // Ensure island 0 has >= 5 eligible young adults
        let on0 = w.agents.iter().filter(|a| a.island_id == 0).count();
        if on0 < 5 {
            let mut extra = w.agents.iter().find(|a| a.island_id == 0).unwrap().clone();
            extra.id = w.next_agent_id;
            w.next_agent_id += 1;
            extra.sex = 1;
            extra.partner_id = 0;
            w.agents.push(extra);
        }
        assert!(w.launch_raft_between(0, 1), "raft launch between island 0 and 1 should succeed");
        assert_eq!(w.total_voyages, 1);
        assert_eq!(w.rafts.len(), 1);
        w.step_n(280);
        assert!(w.rafts.is_empty(), "raft should have reached target island");
        assert!(w.total_first_contacts >= 1, "first contact should be recorded");
        assert_ne!(w.islands[0].contacts_mask & (1 << 1), 0);
        assert_ne!(w.islands[1].contacts_mask & (1 << 0), 0);
        assert!(w.chronicle.iter().any(|c| c.kind == 10));
        assert!(w.chronicle.iter().any(|c| c.kind == 11));
    }

    #[test]
    fn test_recolonization_of_extinct_island() {
        let mut w = DriftWorld::new(11, 192);
        assert!(w.island_count >= 2);
        // Ensure island 0 has >= 5 founders and extinguish island 1
        let on0 = w.agents.iter().filter(|a| a.island_id == 0).count();
        if on0 < 5 {
            let mut extra = w.agents.iter().find(|a| a.island_id == 0).unwrap().clone();
            extra.id = w.next_agent_id;
            w.next_agent_id += 1;
            extra.partner_id = 0;
            w.agents.push(extra);
        }
        w.agents.retain(|a| a.island_id != 1);
        w.islands[1].peak_pop = 6;
        w.islands[1].extinct_logged = true;
        w.recount_islands();
        assert_eq!(w.islands[1].pop, 0);

        assert!(w.launch_raft_between(0, 1));
        w.step_n(280);
        assert!(w.islands[1].pop >= 2, "extinct island should be recolonized with >=2 crew");
        assert!(!w.islands[1].extinct_logged);
        assert!(w.total_recolonizations >= 1);
        assert!(w.chronicle.iter().any(|c| c.kind == 12 && c.island_id == 1));
    }

    #[test]
    fn test_structure_legacy_owner_and_grave_metadata() {
        let mut w = DriftWorld::new(2027, 192);
        w.fast_forward_years(8);
        assert!(!w.structs.is_empty(), "expected fires/huts after 8 years");
        for st in &w.structs {
            assert!(st.owner_seed > 0 && st.owner_seed <= 0x00FF_FFFF, "owner_seed must be lossless 24-bit");
            assert!(st.built_year >= 1, "built_year must be set");
            if st.kind == 5 {
                assert!((1..=6).contains(&st.extra), "grave extra should store death cause 1..=6, got {}", st.extra);
            }
        }
        for ag in &w.agents {
            assert!(ag.name_seed > 0 && ag.name_seed <= 0x00FF_FFFF, "agent name_seed must be lossless 24-bit");
        }
    }

    #[test]
    fn test_binary_save_and_restore_roundtrip() {
        let mut w = DriftWorld::new(2027, 192);
        w.fast_forward_years(4);
        w.focus_pick_interesting();
        let (ptr, len) = w.encode_state();
        let bytes = unsafe { std::slice::from_raw_parts(ptr, len) }.to_vec();
        assert!(bytes.len() > 1000);

        let mut restored = DriftWorld::decode_state(&bytes).expect("decode_state should succeed");
        assert_eq!(restored.year, w.year);
        assert_eq!(restored.tick, w.tick);
        assert_eq!(restored.agents.len(), w.agents.len());
        assert_eq!(restored.structs.len(), w.structs.len());
        assert_eq!(restored.focused_agent_id, w.focused_agent_id);
        assert_eq!(restored.srp.state_matrix, w.srp.state_matrix);
        if !w.structs.is_empty() {
            assert_eq!(restored.structs[0].owner_seed, w.structs[0].owner_seed);
            assert_eq!(restored.structs[0].built_year, w.structs[0].built_year);
        }
        // Restored world should continue stepping cleanly
        restored.advance_next_morning();
        restored.advance_seasons(1);
        assert!(restored.tick > w.tick);
    }
}
