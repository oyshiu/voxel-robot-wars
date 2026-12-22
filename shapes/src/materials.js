// kg per cubic metre of outer shape (parts are hollow), energy to break a chunk (J), hardness and grip
export const MATERIALS = {
  alu: { name: 'Aluminium', density: 190, tough: 420, hard: 1, grip: 0.4, metal: 0.55, rough: 0.42 },
  steel: { name: 'Steel', density: 420, tough: 1500, hard: 2.6, grip: 0.14, metal: 0.75, rough: 0.33 },
  titanium: { name: 'Titanium', density: 255, tough: 840, hard: 1.6, grip: 0.3, metal: 0.65, rough: 0.38 }, // lighter than steel for its strength
  hard: { name: 'Hard steel', density: 420, tough: 900, hard: 4.2, grip: 0.14, metal: 0.85, rough: 0.2 }, // cuts better, but it is brittle
  plastic: { name: 'Plastic', density: 75, tough: 170, hard: 0.45, grip: 0.35, metal: 0, rough: 0.55 },
  rubber: { name: 'Rubber', density: 260, tough: 900, hard: 0.3, grip: 1, metal: 0, rough: 0.95 },
};
// How much damage energy (J) the core takes before the robot is out. Bigger and tougher is better, but not in proportion, so small robots keep a chance.
export const coreHealth = (mat, volume) => 6500 * (MATERIALS[mat].tough / MATERIALS.alu.tough) ** 0.5 * (volume / 0.2) ** 0.4;
