"""Static definition of the demo plants. Every name, rating and price here is fictional demo data."""

from __future__ import annotations

from dataclasses import dataclass, field

SEED = 20261219
DAYS = 91
HOURS = DAYS * 24
START = "2026-09-19T06:00"  # Saturday, morning shift. All times are plant-local without DST shifts.
CLOCK = "2026-12-19T06:00"
SHIFTS = [
    {"id": 0, "name": "Morning", "start": "06:00", "end": "14:00"},
    {"id": 1, "name": "Evening", "start": "14:00", "end": "22:00"},
    {"id": 2, "name": "Night", "start": "22:00", "end": "06:00"},
]


def is_scheduled(day: int, shift: int) -> bool:
    """Weekdays run three shifts, Saturday runs the morning shift, Sunday is closed. Day 0 is a Saturday."""
    dow = day % 7
    if dow == 0:
        return shift == 0
    return dow != 1


@dataclass(frozen=True)
class Kind:
    """Typical operating envelope for a machine category."""

    vib: float  # mm/s RMS, healthy, running
    temp: float  # degrees C, bearing or oil
    pres: float | None  # bar, None when the machine has no pressurised circuit
    cur: float  # A, motor current
    kw: float  # average electrical load when running
    idle: float  # share of running load drawn when powered but idle
    modes: tuple[str, ...]


KINDS: dict[str, Kind] = {
    "CNC machining centre": Kind(1.6, 48, 62, 38, 21, 0.24, ("bearing_wear", "imbalance", "hydraulic_leak")),
    "CNC lathe": Kind(1.5, 46, 55, 32, 17, 0.24, ("bearing_wear", "imbalance", "hydraulic_leak")),
    "Grinding machine": Kind(1.1, 44, 40, 27, 15, 0.26, ("imbalance", "bearing_wear")),
    "Hydraulic press": Kind(2.2, 52, 180, 74, 42, 0.30, ("hydraulic_leak", "overheating")),
    "Induction furnace": Kind(0.7, 66, 4.5, 140, 88, 0.22, ("overheating",)),
    "Washing station": Kind(1.3, 55, 6.2, 24, 14, 0.32, ("hydraulic_leak", "bearing_wear")),
    "Welding robot cell": Kind(0.9, 43, 6.0, 41, 19, 0.20, ("overheating", "imbalance")),
    "Assembly station": Kind(0.8, 36, 6.1, 11, 5.5, 0.25, ("imbalance", "hydraulic_leak")),
    "Conveyor drive": Kind(1.9, 42, None, 14, 6.5, 0.18, ("bearing_wear", "overheating")),
    "Leak test bench": Kind(0.6, 34, 7.5, 9, 4.0, 0.28, ("hydraulic_leak",)),
    "Packaging machine": Kind(1.4, 39, 6.0, 13, 6.8, 0.25, ("bearing_wear", "imbalance")),
    "Air compressor": Kind(2.6, 74, 7.2, 96, 54, 0.42, ("bearing_wear", "overheating")),
    "Cutting laser": Kind(0.6, 38, 11.0, 62, 34, 0.34, ("overheating",)),
    "Press brake": Kind(1.8, 47, 165, 44, 23, 0.26, ("hydraulic_leak", "imbalance")),
    "Paint booth": Kind(1.2, 58, 3.2, 52, 31, 0.36, ("overheating", "bearing_wear")),
}

FAILURE_MODES = {
    "bearing_wear": {
        "label": "Bearing wear",
        "effect": {"vib": 3.2, "temp": 14, "pres": 0.0, "cur": 0.10},
        "action": "Inspect and replace the drive-end bearing; check lubrication and alignment.",
        "cost": 34000,
    },
    "imbalance": {
        "label": "Imbalance or tool wear",
        "effect": {"vib": 2.7, "temp": 5, "pres": 0.0, "cur": 0.06},
        "action": "Check spindle runout and balance; change worn tooling.",
        "cost": 18000,
    },
    "hydraulic_leak": {
        "label": "Hydraulic or pneumatic leak",
        "effect": {"vib": 0.5, "temp": 9, "pres": -0.24, "cur": 0.09},
        "action": "Trace the leak with an ultrasonic detector; replace seals and hoses.",
        "cost": 21000,
    },
    "overheating": {
        "label": "Cooling or lubrication fault",
        "effect": {"vib": 0.6, "temp": 24, "pres": -0.03, "cur": 0.17},
        "action": "Clean the cooling circuit, check coolant flow and lubricant condition.",
        "cost": 26000,
    },
    "electrical": {
        "label": "Electrical or control fault",
        "effect": {"vib": 0.0, "temp": 0, "pres": 0.0, "cur": 0.0},
        "action": "Check drives, contactors and control cabinet; no sensor precursor expected.",
        "cost": 15000,
    },
}


@dataclass(frozen=True)
class Machine:
    id: str
    name: str
    kind: str
    line: str
    cycle: float | None  # ideal cycle time, seconds. None for support equipment that makes no units.
    installed: int
    x: int
    y: int
    idle_factor: float = 1.0  # multiplies the category idle share; above 1 means poor standby control


@dataclass(frozen=True)
class Line:
    id: str
    factory: str
    name: str
    product: str
    target_oee: float
    margin: float  # contribution margin per good unit, SEK
    price: float  # selling price per good unit, SEK
    machines: list[Machine] = field(default_factory=list)


def _line(lid, factory, name, product, target, margin, price, rows, y):
    machines = []
    for i, row in enumerate(rows):
        mid, mname, kind, cycle, year = row[:5]
        machines.append(Machine(mid, mname, kind, lid, cycle, year, i, y, row[5] if len(row) > 5 else 1.0))
    return Line(lid, factory, name, product, target, margin, price, machines)


FACTORIES = [
    {"id": "F1", "name": "Factory Pulse Manufacturing Plant", "short": "Eskilstuna plant", "city": "Eskilstuna", "country": "Sweden"},
    {"id": "F2", "name": "Factory Pulse Fabrication Plant", "short": "Trollhättan plant", "city": "Trollhättan", "country": "Sweden"},
]

LINES = [
    _line("L1", "F1", "Line 1 Machining", "Pump housing", 0.74, 210, 940, [
        ("M-101", "Rough mill A", "CNC machining centre", 92, 2017),
        ("M-102", "Finish mill B", "CNC machining centre", 96, 2018),
        ("M-103", "Boring centre", "CNC machining centre", 88, 2019),
        ("M-104", "Transfer drive motor", "Conveyor drive", 80, 2015),
        ("M-105", "Surface grinder", "Grinding machine", 84, 2016),
        ("M-106", "Parts washer", "Washing station", 78, 2018),
        ("M-107", "Leak test bench", "Leak test bench", 82, 2020),
    ], 0),
    _line("L2", "F1", "Line 2 Forming", "Mounting bracket", 0.72, 74, 320, [
        ("M-201", "Blanking press", "Hydraulic press", 41, 2012, 1.75),
        ("M-202", "Induction heater", "Induction furnace", 43, 2014, 1.6),
        ("M-203", "Forming press", "Hydraulic press", 45, 2013, 1.75),
        ("M-204", "Trim press", "Hydraulic press", 39, 2016, 1.5),
        ("M-205", "Bracket washer", "Washing station", 38, 2017, 1.3),
        ("M-206", "Main air compressor", "Air compressor", None, 2011, 1.3),
    ], 1),
    _line("L3", "F1", "Line 3 Shafts", "Drive shaft", 0.75, 165, 710, [
        ("M-301", "CNC lathe A", "CNC lathe", 74, 2019),
        ("M-302", "CNC lathe B", "CNC lathe", 77, 2019),
        ("M-303", "Induction hardener", "Induction furnace", 70, 2016),
        ("M-304", "Cylindrical grinder", "Grinding machine", 81, 2014),
        ("M-305", "Straightening press", "Hydraulic press", 66, 2018),
        ("M-306", "Shaft washer", "Washing station", 62, 2020),
    ], 2),
    _line("L4", "F1", "Line 4 Assembly", "Pump unit", 0.77, 430, 2650, [
        ("M-401", "Welding robot cell", "Welding robot cell", 104, 2021),
        ("M-402", "Assembly station A", "Assembly station", 108, 2020),
        ("M-403", "Assembly station B", "Assembly station", 112, 2020),
        ("M-404", "Assembly conveyor", "Conveyor drive", 95, 2018),
        ("M-405", "End-of-line tester", "Leak test bench", 101, 2021),
        ("M-406", "Case packer", "Packaging machine", 90, 2019),
    ], 3),
    _line("L5", "F2", "Line 5 Sheet metal", "Enclosure panel", 0.73, 96, 410, [
        ("M-501", "Fibre laser", "Cutting laser", 58, 2020),
        ("M-502", "Press brake A", "Press brake", 63, 2016),
        ("M-503", "Press brake B", "Press brake", 61, 2016),
        ("M-504", "Panel washer", "Washing station", 52, 2019),
        ("M-505", "Site air compressor", "Air compressor", None, 2013),
    ], 0),
    _line("L6", "F2", "Line 6 Coating", "Coated enclosure", 0.74, 188, 860, [
        ("M-601", "Welding robot cell", "Welding robot cell", 86, 2019),
        ("M-602", "Paint booth", "Paint booth", 90, 2017),
        ("M-603", "Curing oven", "Induction furnace", 84, 2017),
        ("M-604", "Panel packer", "Packaging machine", 72, 2021),
    ], 1),
]

MACHINES = [m for line in LINES for m in line.machines]
LINE_BY_ID = {line.id: line for line in LINES}

# Story beats: a developing fault that is still running at the demo clock.
# (machine, mode, onset in hours before the clock, hours after the clock when it would fail)
DEVELOPING = [
    ("M-104", "bearing_wear", 300, 40),
    ("M-203", "hydraulic_leak", 330, 120),
    ("M-302", "imbalance", 260, 210),
    ("M-206", "overheating", 240, 260),
    ("M-603", "overheating", 260, 90),
]
IN_MAINTENANCE = "M-305"  # planned job in progress at the clock

USERS = [
    ("anna.lindqvist", "Anna Lindqvist", "plant_manager"),
    ("erik.sandberg", "Erik Sandberg", "production_manager"),
    ("maja.holm", "Maja Holm", "maintenance_engineer"),
    ("johan.nyberg", "Johan Nyberg", "energy_manager"),
    ("sara.ekman", "Sara Ekman", "analyst"),
    ("karin.dahl", "Karin Dahl", "manufacturing_director"),
    ("lars.berg", "Lars Berg", "executive"),
]
TECHNICIANS = ["Maja Holm", "Oskar Lund", "Nils Forsberg", "Elin Wikström"]
