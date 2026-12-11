// Front-door speaker adapter ring, prototype v0 - NOT TEST-FITTED YET
// Car:      Suzuki Swift 2024+ (ZCEDS / ZDEDS / ZCDDS / ZDDDS, EU "SWIFT VI", AU "UZ")
// Speaker:  Focal PS 165 FSE / PS 165 FE / 165 SF (flange 165, 4 slots on 155.5, basket 143.6)
// Source:   https://mascza.github.io/suzuki-swift-2024/  (section 1.4)
// Door-side geometry follows the measured Suzuki pattern of Thingiverse 6607869
// "Suzuki Vitara Speaker Ring Adapter" by zarkov1994 (CC BY-SA): 3 holes at 120 deg on 154 mm.
// Licence of this file: CC BY-SA 4.0.
// Check before printing: the three door holes should be 133.4 mm apart (centre to centre).

h          = 20;     // ring height. 16 = UTTERG NCDQ-1, 20 = Vitara ring, 23.5 = previous-gen ZC33S OEM standoff
od         = 168;    // outer diameter (Focal flange is 165)
bore       = 146.4;  // inner diameter (Focal basket 143.6; Vitara ring 146). Door counterbores break slightly into it, as on the Vitara ring

// door side (Suzuki): 3 x 120 deg
door_pcd   = 154;    // hole circle diameter
door_hole  = 4.5;    // through hole for the OEM screw
door_cb_d  = 9;      // counterbore for the screw head, from the speaker face
door_web   = 11.5;   // height of the counterbore floor above the door face
peg_w      = 6.5;    // square pocket over the OEM peg / grommet ...
peg_h      = 10;     // ... from the door face up to this height
entry_w    = 8;      // wider entry step at the door face
entry_h    = 1;

// speaker side (Focal): 4 x 90 deg, clocked 45 deg from the first door hole
spk_pcd    = 155.5;
spk_hole   = 4.0;    // for M3 heat-set inserts (use 2.8 for M3 self-tappers)
spk_depth  = 8;
spk_clock  = 45;

$fn = 160;
assert(h > door_web + 3, "ring too low for the door-side counterbores");
assert(h > spk_depth + 1, "ring too low for the speaker holes");

difference() {
    cylinder(d = od, h = h);
    translate([0, 0, -1]) cylinder(d = bore, h = h + 2);
    // door holes, angle measured clockwise from +Y
    for (a = [0, 120, 240]) rotate([0, 0, -a]) translate([0, door_pcd / 2, 0]) {
        translate([0, 0, -1]) cylinder(d = door_hole, h = h + 2, $fn = 48);
        translate([0, 0, door_web]) cylinder(d = door_cb_d, h = h, $fn = 64);
        translate([-peg_w / 2, -peg_w / 2, -1]) cube([peg_w, peg_w, peg_h + 1]);
        translate([-entry_w / 2, -entry_w / 2, -1]) cube([entry_w, entry_w, entry_h + 1]);
    }
    // speaker holes from the top face
    for (a = [0 : 90 : 270]) rotate([0, 0, -(a + spk_clock)])
        translate([0, spk_pcd / 2, h - spk_depth]) cylinder(d = spk_hole, h = spk_depth + 1, $fn = 48);
}
