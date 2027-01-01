pub mod archipelago;
pub mod agents;
pub mod ecology;
pub mod focus;
pub mod pack;
pub mod persist;
pub mod voyages;

use crate::guard::{InterventionError, RiverbedBoundaryGuard};
use crate::rng::Mulberry32;
use crate::srp::EpochCanonicalDeltaNetSrp;

pub const MAX_ISLANDS: usize = 5;
pub const MAX_POP: usize = 640;
pub const MAX_WILDLIFE: usize = 48;
pub const MAX_BIRDS: usize = 36;
pub const MAX_FLOTSAM: usize = 24;
pub const MAX_GRAVES: usize = 64;
pub const MAX_STRUCTS: usize = 256;
pub const MAX_CHRONICLE: usize = 48;
pub const MAX_RAFTS: usize = 12;

pub const TELEMETRY_LEN: usize = 36;
pub const ISLAND_STRIDE: usize = 18;
pub const TILE_STRIDE: usize = 8;
pub const STRUCT_STRIDE: usize = 12;
pub const FLOTSAM_STRIDE: usize = 6;
pub const AGENT_STRIDE: usize = 16;
pub const WILDLIFE_STRIDE: usize = 7;
pub const FOCUS_LEN: usize = 56;
pub const CHRONICLE_STRIDE: usize = 8;
pub const OVERHEARD_LEN: usize = 24;
pub const RAFT_STRIDE: usize = 10;

// Focus recent event bit flags (0..27)
pub const FEV_DRANK_SPRING: u32 = 1 << 0;
pub const FEV_ATE_FRUIT: u32 = 1 << 1;
pub const FEV_CAUGHT_FISH: u32 = 1 << 2;
pub const FEV_HUNTED_PREY: u32 = 1 << 3;
pub const FEV_PICKED_HERB: u32 = 1 << 4;
pub const FEV_FOUND_FLOTSAM: u32 = 1 << 5;
pub const FEV_FOREIGN_WRECK: u32 = 1 << 6;
pub const FEV_LIT_FIRE: u32 = 1 << 7;
pub const FEV_TENDED_FIRE: u32 = 1 << 8;
pub const FEV_FIRE_OUT: u32 = 1 << 9;
pub const FEV_BUILT_BIVOUAC: u32 = 1 << 10;
pub const FEV_BUILT_HUT: u32 = 1 << 11;
pub const FEV_COHABIT_FORMED: u32 = 1 << 12;
pub const FEV_PREGNANT_START: u32 = 1 << 13;
pub const FEV_BIRTH_GIVEN: u32 = 1 << 14;
pub const FEV_PARTNER_DIED: u32 = 1 << 15;
pub const FEV_PASSED_GRAVE: u32 = 1 << 16;
pub const FEV_BEAST_SCARE: u32 = 1 << 17;
pub const FEV_FEVER_ONSET: u32 = 1 << 18;
pub const FEV_RECOVERED: u32 = 1 << 19;
pub const FEV_STORM_SHELTER: u32 = 1 << 20;
pub const FEV_DISASTER_FLEE: u32 = 1 << 21;
pub const FEV_VORTEX_EVAP: u32 = 1 << 22;
pub const FEV_HEARD_VOICE: u32 = 1 << 23;
pub const FEV_SAW_RAFT: u32 = 1 << 24;
pub const FEV_VOYAGE_SAIL: u32 = 1 << 25;
pub const FEV_FIRST_CONTACT: u32 = 1 << 26;
pub const FEV_RECOLONIZED: u32 = 1 << 27;

#[derive(Clone, Debug, Default)]
pub struct Island {
    pub valid: bool,
    pub id: u8,
    pub archetype: u8, // 0=Jungle, 1=Reef, 2=Volcanic, 3=Atoll, 4=Barren
    pub cx: f32,
    pub cy: f32,
    pub radius: f32,
    pub land_tiles: u32,
    pub spring_x: usize,
    pub spring_y: usize,
    pub dialect_origin: f32,
    pub name_seed: u32,
    pub pop: u32,
    pub peak_pop: u32,
    pub fires_lit: u32,
    pub huts: u32,
    pub prey: u32,
    pub beasts: u32,
    pub extinct_logged: bool,
    pub first_fire_logged: bool,
    pub first_birth_logged: bool,
    pub first_hut_logged: bool,
    pub prey_extinct_logged: bool,
    pub foreign_wreck_logged: bool,
    pub had_prey: bool,
    pub max_gen: u32,
    pub last_survivor_name_seed: u32,
    pub last_survivor_age: f32,
    pub fertility_bias: f32,
    pub wood_bias: f32,
    pub fish_bias: f32,
    pub cold_bias: f32,
    pub contacts_mask: u8,
    pub raft_cooldown: u16,
    pub voyages_launched: u32,
    pub sail_hue: f32,
}

#[derive(Clone, Debug)]
pub struct DriftStruct {
    pub x: usize,
    pub y: usize,
    pub island_id: u8,
    pub kind: u8, // 1=fire, 2=bivouac, 3=hut, 4=store, 5=grave
    pub fuel_or_hp: f32,
    pub max_val: f32,
    pub extra: u32, // grave: death cause (1..6); fire: lit(1)/out(0)
    pub age_years: f32,
    pub owner_seed: u32,
    pub owner_meta: u8, // bit0 = sex, bit1 = dialect < 0
    pub built_year: u32,
    pub owner_age: f32,
}

#[derive(Clone, Debug)]
pub struct Flotsam {
    pub x: usize,
    pub y: usize,
    pub island_id: u8,
    pub kind: u8, // 1=driftwood, 2=cloth_jar, 3=foreign_seed, 4=foreign_wreck
    pub ttl: u32,
}

#[derive(Clone, Debug)]
pub struct Castaway {
    pub id: u32,
    pub name_seed: u32,
    pub island_id: u8,
    pub parent_id: u32,
    pub partner_id: u32,
    pub cohabit_target_id: u32,
    pub cohabit_score: f32,
    pub lineage_bits: u32,
    pub gen: u32,
    pub sex: u8, // 0=female, 1=male
    pub age_years: f32,
    pub x: usize,
    pub y: usize,
    pub fx: f32,
    pub fy: f32,
    pub home_x: usize,
    pub home_y: usize,
    pub has_home: bool,
    pub satiety: f32,
    pub hydration: f32,
    pub warmth: f32,
    pub energy: f32,
    pub gut_tone: f32,
    pub hunger_ticks: u16,
    pub thirst_ticks: u16,
    pub cold_ticks: u16,
    pub grief_ticks: u16,
    pub health_state: u8, // 0=ok, 1=inc, 2=fever, 3=rec
    pub disease_ticks: u16,
    pub immunity_base: f32,
    pub acquired_immunity: f32,
    pub pregnant_ticks: u16, // 0 = not pregnant, 1..=180 (~3 seasons)
    pub postpartum_ticks: u16,
    pub carry_wood: u8,
    pub carry_herb: u8,
    pub carry_food: f32,
    pub last_meal_kind: u8, // 0=none, 1=fruit, 2=fish, 3=meat, 4=herb
    pub state: u8,          // 0=roam, 1=gather, 2=warm, 3=build, 4=rest, 5=flee, 6=care
    pub dialect: f32,
    pub crowd_pref: f32,
    pub bravery: f32,
    pub dir_hint: u8,
    pub dir_x: f32,
    pub walk_phase: f32,
    pub boarding_raft_id: u32,
}

#[derive(Clone, Debug)]
pub struct Raft {
    pub id: u32,
    pub origin_island: u8,
    pub target_island: u8,
    pub fx: f32,
    pub fy: f32,
    pub target_x: f32,
    pub target_y: f32,
    pub heading: f32,
    pub progress: f32,
    pub speed: f32,
    pub hp: f32,
    pub sail_hue: f32,
    pub wake_phase: f32,
    pub crew_ids: [u32; 3],
    pub crew_count: u8,
}

impl Castaway {
    #[inline]
    pub fn stage(&self) -> u8 {
        if self.age_years < 2.0 {
            0 // infant
        } else if self.age_years < 7.0 {
            1 // toddler
        } else if self.age_years < 15.0 {
            2 // child
        } else {
            3 // adult
        }
    }

    #[inline]
    pub fn owner_meta(&self) -> u8 {
        (self.sex & 1) | if self.dialect < 0.0 { 2 } else { 0 }
    }
}

#[derive(Clone, Debug)]
pub struct Wildlife {
    pub island_id: u8,
    pub kind: u8, // 0=prey, 1=beast
    pub x: usize,
    pub y: usize,
    pub fx: f32,
    pub fy: f32,
    pub energy: f32,
    pub heading: f32,
    pub phase: f32,
    pub repro_ticks: u16,
}

#[derive(Clone, Debug)]
pub struct Bird {
    pub island_id: u8,
    pub target_island: u8,
    pub fx: f32,
    pub fy: f32,
    pub altitude: f32,
    pub heading: f32,
    pub speed: f32,
    pub phase: f32,
    pub retarget_ticks: u16,
}

#[derive(Clone, Debug, Default)]
pub struct ChronicleEntry {
    pub seq: u32,
    pub year: u32,
    pub island_id: u8,
    pub kind: u8, // 1=drift, 2=first_fire, 3=first_birth, 4=first_hut, 5=prey_extinct, 6=disaster, 7=foreign_wreck, 8=island_extinct, 9=all_extinct
    pub actor_id: u32,
    pub actor_name_seed: u32,
    pub actor_age: f32,
    pub extra: u32,
}

#[derive(Clone, Debug)]
pub struct Disaster {
    pub kind: u8, // 1=typhoon, 2=eruption, 3=drought
    pub island_id: u8,
    pub ticks_left: u32,
    pub total_ticks: u32,
}

pub struct DriftWorld {
    pub seed: u32,
    pub n: usize,
    pub cells: usize,
    pub env_rng: Mulberry32,
    pub agent_rng: Mulberry32,
    pub evo_rng: Mulberry32,
    pub srp: EpochCanonicalDeltaNetSrp,
    pub guard: RiverbedBoundaryGuard,

    pub tick: u64,
    pub ticks_per_season: u64,
    pub season: u32,
    pub year: u32,
    pub day_of_year: u32,
    pub day_seconds: f64,
    pub realtime_macro_accum: f64,

    pub weather_kind: u8, // 0=clear, 1=fog, 2=rain, 3=storm, 4=cold_wind
    pub weather_intensity: f32,
    pub weather_timer: u32,
    pub humidity: f64,
    pub disaster: Option<Disaster>,
    pub disaster_cooldown: u32,

    pub island_count: usize,
    pub islands: [Island; MAX_ISLANDS],

    // Grid layers (length = cells)
    pub elev: Vec<f32>,
    pub island_map: Vec<i8>,
    pub freshwater: Vec<f32>,
    pub fruit: Vec<f32>,
    pub timber: Vec<f32>,
    pub herb: Vec<f32>,
    pub fish: Vec<f32>,
    pub scar: Vec<f32>,
    pub soil_expose: Vec<f32>,
    pub occ_scratch: Vec<u16>,

    // Entities
    pub structs: Vec<DriftStruct>,
    pub flotsam: Vec<Flotsam>,
    pub agents: Vec<Castaway>,
    pub wildlife: Vec<Wildlife>,
    pub birds: Vec<Bird>,
    pub rafts: Vec<Raft>,
    pub next_agent_id: u32,
    pub next_raft_id: u32,

    // History & Epilogue
    pub chronicle: Vec<ChronicleEntry>,
    pub chronicle_seq: u32,
    pub total_births: u32,
    pub total_deaths: u32,
    pub total_graves: u32,
    pub total_voyages: u32,
    pub total_first_contacts: u32,
    pub total_recolonizations: u32,
    pub all_extinct: bool,
    pub epilogue_year: u32,
    pub last_survivor_name_seed: u32,
    pub last_survivor_age: f32,
    pub last_survivor_island: u8,

    // Minimal user intervention budget
    pub pebble_budget: u32,
    pub pebble_max: u32,
    pub pebble_recharge_ticks: u32,
    pub spring_boost: Vec<f32>,

    // Focus resident state (Riverbed Theory UZU micro-layer)
    pub focused_agent_id: u32,
    pub focus_gen_hops: u32,
    pub focus_events: u32,
    pub focus_vortex_ttl: f32,
    pub focus_bias_scent: f32,
    pub focus_bias_fear: f32,
    pub focus_ancestor_cause: u8,
    pub focus_ancestor_name_seed: u32,
    pub focus_pick_nonce: u32,
    pub focus_last_x: usize,
    pub focus_last_y: usize,

    // Packed zero-copy FFI buffers
    pub telemetry_packed: [f64; TELEMETRY_LEN],
    pub island_packed: [f64; MAX_ISLANDS * ISLAND_STRIDE],
    pub tile_packed: Vec<f32>,
    pub struct_packed: Vec<f32>,
    pub struct_packed_count: usize,
    pub flotsam_packed: Vec<f32>,
    pub flotsam_packed_count: usize,
    pub agent_packed: Vec<f32>,
    pub wildlife_packed: Vec<f32>,
    pub wildlife_packed_count: usize,
    pub raft_packed: Vec<f32>,
    pub raft_packed_count: usize,
    pub focus_packed: [f64; FOCUS_LEN],
    pub chronicle_packed: [f64; MAX_CHRONICLE * CHRONICLE_STRIDE],
    pub overheard_packed: [f64; OVERHEARD_LEN],
    pub agent_pos_scratch: [f32; 4],
    pub save_buf: Vec<u8>,
}

impl DriftWorld {
    pub fn new(seed: u32, grid_size: usize) -> Self {
        let n = grid_size.clamp(64, 224);
        let cells = n * n;
        let mut w = Self {
            seed,
            n,
            cells,
            env_rng: Mulberry32::new(seed ^ 0x1357_9BDF),
            agent_rng: Mulberry32::new(seed ^ 0x9E37_79B9),
            evo_rng: Mulberry32::new(seed ^ 0x7F4A_7C15),
            srp: EpochCanonicalDeltaNetSrp::new(),
            guard: RiverbedBoundaryGuard::new(),
            tick: 0,
            ticks_per_season: 60,
            season: 1,
            year: 1,
            day_of_year: 1,
            day_seconds: 10.5 * 3600.0,
            realtime_macro_accum: 0.0,
            weather_kind: 0,
            weather_intensity: 0.15,
            weather_timer: 24,
            humidity: 0.55,
            disaster: None,
            disaster_cooldown: 240,
            island_count: 0,
            islands: core::array::from_fn(|_| Island::default()),
            elev: vec![0.0; cells],
            island_map: vec![-1; cells],
            freshwater: vec![0.0; cells],
            fruit: vec![0.0; cells],
            timber: vec![0.0; cells],
            herb: vec![0.0; cells],
            fish: vec![0.0; cells],
            scar: vec![0.0; cells],
            soil_expose: vec![0.0; cells],
            occ_scratch: vec![0; cells],
            structs: Vec::with_capacity(MAX_STRUCTS),
            flotsam: Vec::with_capacity(MAX_FLOTSAM),
            agents: Vec::with_capacity(MAX_POP),
            wildlife: Vec::with_capacity(MAX_WILDLIFE),
            birds: Vec::with_capacity(MAX_BIRDS),
            rafts: Vec::with_capacity(MAX_RAFTS),
            next_agent_id: 1,
            next_raft_id: 1,
            chronicle: Vec::with_capacity(MAX_CHRONICLE),
            chronicle_seq: 0,
            total_births: 0,
            total_deaths: 0,
            total_graves: 0,
            total_voyages: 0,
            total_first_contacts: 0,
            total_recolonizations: 0,
            all_extinct: false,
            epilogue_year: 0,
            last_survivor_name_seed: 0,
            last_survivor_age: 0.0,
            last_survivor_island: 0,
            pebble_budget: 3,
            pebble_max: 3,
            pebble_recharge_ticks: 0,
            spring_boost: vec![0.0; cells],
            focused_agent_id: 0,
            focus_gen_hops: 0,
            focus_events: 0,
            focus_vortex_ttl: 0.0,
            focus_bias_scent: 0.0,
            focus_bias_fear: 0.0,
            focus_ancestor_cause: 0,
            focus_ancestor_name_seed: 0,
            focus_pick_nonce: 0,
            focus_last_x: n / 2,
            focus_last_y: n / 2,
            telemetry_packed: [0.0; TELEMETRY_LEN],
            island_packed: [0.0; MAX_ISLANDS * ISLAND_STRIDE],
            tile_packed: vec![0.0; cells * TILE_STRIDE],
            struct_packed: vec![0.0; MAX_STRUCTS * STRUCT_STRIDE],
            struct_packed_count: 0,
            flotsam_packed: vec![0.0; MAX_FLOTSAM * FLOTSAM_STRIDE],
            flotsam_packed_count: 0,
            agent_packed: vec![0.0; MAX_POP * AGENT_STRIDE],
            wildlife_packed: vec![0.0; (MAX_WILDLIFE + MAX_BIRDS) * WILDLIFE_STRIDE],
            wildlife_packed_count: 0,
            raft_packed: vec![0.0; MAX_RAFTS * RAFT_STRIDE],
            raft_packed_count: 0,
            focus_packed: [0.0; FOCUS_LEN],
            chronicle_packed: [0.0; MAX_CHRONICLE * CHRONICLE_STRIDE],
            overheard_packed: [0.0; OVERHEARD_LEN],
            agent_pos_scratch: [0.0; 4],
            save_buf: Vec::new(),
        };

        w.generate_archipelago();
        w.spawn_initial_ecology();
        w.spawn_initial_castaways();
        w.recount_islands();
        w.sync_render_buffers();
        w
    }

    #[inline]
    pub fn night_factor(&self) -> f64 {
        let hr = (self.day_seconds / 3600.0) % 24.0;
        if hr >= 20.0 || hr < 4.5 {
            1.0
        } else if hr < 7.0 {
            1.0 - (hr - 4.5) / 2.5
        } else if hr > 17.5 {
            (hr - 17.5) / 2.5
        } else {
            0.0
        }
    }

    pub fn push_chronicle(
        &mut self,
        island_id: u8,
        kind: u8,
        actor_id: u32,
        actor_name_seed: u32,
        actor_age: f32,
        extra: u32,
    ) {
        self.chronicle_seq = self.chronicle_seq.saturating_add(1);
        let entry = ChronicleEntry {
            seq: self.chronicle_seq,
            year: self.year,
            island_id,
            kind,
            actor_id,
            actor_name_seed,
            actor_age,
            extra,
        };
        if self.chronicle.len() >= MAX_CHRONICLE {
            self.chronicle.remove(0);
        }
        self.chronicle.push(entry);
    }

    pub fn surface_height_at(&self, x: usize, y: usize) -> f32 {
        let cx = x.min(self.n - 1);
        let cy = y.min(self.n - 1);
        let e = self.elev[cy * self.n + cx];
        if e <= 0.12 {
            0.0
        } else {
            (e - 0.12) * 11.5
        }
    }

    #[inline]
    pub fn is_land(&self, x: usize, y: usize) -> bool {
        if x >= self.n || y >= self.n {
            return false;
        }
        self.elev[y * self.n + x] >= 0.14
    }

    #[inline]
    pub fn is_beach(&self, x: usize, y: usize) -> bool {
        if x >= self.n || y >= self.n {
            return false;
        }
        let e = self.elev[y * self.n + x];
        (0.14..0.28).contains(&e)
    }

    pub fn recount_islands(&mut self) {
        for i in 0..self.island_count {
            self.islands[i].pop = 0;
            self.islands[i].fires_lit = 0;
            self.islands[i].huts = 0;
            self.islands[i].prey = 0;
            self.islands[i].beasts = 0;
        }
        for ag in &self.agents {
            let iid = ag.island_id as usize;
            if iid < self.island_count {
                let isl = &mut self.islands[iid];
                isl.pop += 1;
                if ag.gen > isl.max_gen {
                    isl.max_gen = ag.gen;
                }
            }
        }
        for i in 0..self.island_count {
            if self.islands[i].pop > self.islands[i].peak_pop {
                self.islands[i].peak_pop = self.islands[i].pop;
            }
        }
        for st in &self.structs {
            let iid = st.island_id as usize;
            if iid < self.island_count {
                if st.kind == 1 && st.extra != 0 {
                    self.islands[iid].fires_lit += 1;
                } else if st.kind == 2 || st.kind == 3 || st.kind == 4 {
                    self.islands[iid].huts += 1;
                }
            }
        }
        for wl in &self.wildlife {
            let iid = wl.island_id as usize;
            if iid < self.island_count {
                if wl.kind == 0 {
                    self.islands[iid].prey += 1;
                } else {
                    self.islands[iid].beasts += 1;
                }
            }
        }
    }

    pub fn step_n(&mut self, steps: u32) {
        for _ in 0..steps {
            self.step();
        }
        self.sync_render_buffers();
    }

    pub fn fast_forward_years(&mut self, years: u32) {
        let total = (years as u64) * 4 * self.ticks_per_season;
        for _ in 0..total {
            self.step();
        }
        self.sync_render_buffers();
    }

    pub fn step(&mut self) {
        self.step_macro_preserve_clock();
        let ticks_per_year = self.ticks_per_season * 4;
        let frac = ((self.tick % ticks_per_year) as f64) / (ticks_per_year as f64);
        let total_days = frac * 365.0;
        self.day_of_year = (total_days.floor() as u32 + 1).clamp(1, 365);
        self.day_seconds = ((total_days.fract() * 86_400.0) + 10.5 * 3600.0) % 86_400.0;
    }

    pub(super) fn step_macro_preserve_clock(&mut self) {
        self.tick += 1;

        let decay = (-1.52_f32 / 5.75_f32).exp();
        self.focus_bias_scent *= decay;
        self.focus_bias_fear *= decay;

        if self.pebble_budget < self.pebble_max && self.disaster.is_none() {
            self.pebble_recharge_ticks += 1;
            if self.pebble_recharge_ticks >= 70 {
                self.pebble_budget += 1;
                self.pebble_recharge_ticks = 0;
            }
        }

        // Advance calendar seasons
        if self.tick % self.ticks_per_season == 0 {
            self.season += 1;
            if self.season > 4 {
                self.season = 1;
                self.year += 1;
            }
            self.step_srp_epoch();
        }

        self.step_weather_and_disaster();
        self.step_ecology();
        self.step_agents();
        self.step_voyages();
        self.recount_islands();
        self.check_extinctions();
    }

    fn step_srp_epoch(&mut self) {
        let ep = (self.year as u64) * 4 + (self.season as u64);
        let total_pop: u32 = self.agents.len() as u32;
        let fires: u32 = self.islands[..self.island_count].iter().map(|i| i.fires_lit).sum();
        let q = (if self.humidity > 0.62 { 1 } else { 0 })
            + (if self.weather_kind == 3 { 2 } else { 0 })
            + (if total_pop >= 30 { 4 } else { 0 })
            + (if fires == 0 { 8 } else { 0 });
        self.srp.record_event(ep, q & 15, false);
        self.srp.evaluate(ep);
        let hut_count: u32 = self.islands[..self.island_count].iter().map(|i| i.huts).sum();
        self.guard.record_seasonal_activity(hut_count, self.disaster.is_some());
    }

    fn check_extinctions(&mut self) {
        let mut alive_islands = 0usize;
        for i in 0..self.island_count {
            let (pop, extinct_logged, peak_pop, ns, age, had_prey, prey, prey_extinct_logged) = {
                let isl = &self.islands[i];
                (
                    isl.pop,
                    isl.extinct_logged,
                    isl.peak_pop,
                    isl.last_survivor_name_seed,
                    isl.last_survivor_age,
                    isl.had_prey,
                    isl.prey,
                    isl.prey_extinct_logged,
                )
            };
            if pop > 0 {
                alive_islands += 1;
            } else if !extinct_logged && peak_pop > 0 {
                self.islands[i].extinct_logged = true;
                self.push_chronicle(i as u8, 8, 0, ns, age, peak_pop);
            }
            if had_prey && prey == 0 && !prey_extinct_logged {
                self.islands[i].prey_extinct_logged = true;
                self.push_chronicle(i as u8, 5, 0, 0, 0.0, 0);
            }
        }
        if alive_islands == 0 && !self.all_extinct && self.island_count > 0 {
            self.all_extinct = true;
            self.epilogue_year = self.year;
            let li = self.last_survivor_island;
            let ns = self.last_survivor_name_seed;
            let age = self.last_survivor_age;
            self.push_chronicle(li, 9, 0, ns, age, self.total_births);
        }
    }
}
