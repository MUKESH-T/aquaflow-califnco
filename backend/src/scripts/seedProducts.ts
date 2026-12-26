
import { adminDb } from "../config/firebase";

const categories = [
  {
    id: "purifiers",
    name: "Water Purifiers",
    products: [
      "AquaPure RO",
      "AquaPure RO+UV",
      "AquaPure RO+UV+UF",
      "Crystal Clear RO",
      "Crystal Clear UV",
      "SmartPure 7 Stage",
      "SmartPure Copper",
      "AquaMax Alkaline",
      "AquaMax Mineral",
      "PureLife Wall Mount",
      "PureLife Under Sink",
      "AquaFlow Premium RO",
    ],
  },
  {
    id: "dispensers",
    name: "Water Dispensers",
    products: [
      "Hot and Cold Dispenser",
      "Tabletop Water Dispenser",
      "Bottom Load Dispenser",
      "Top Load Dispenser",
      "Commercial Water Dispenser",
      "Stainless Steel Dispenser",
      "Mini Water Dispenser",
      "Digital Water Dispenser",
    ],
  },
  {
    id: "pumps",
    name: "Water Pumps",
    products: [
      "RO Booster Pump 75 GPD",
      "RO Booster Pump 100 GPD",
      "RO Booster Pump 150 GPD",
      "RO High Pressure Pump",
      "RO Low Noise Pump",
      "Domestic Water Pump",
      "Commercial RO Pump",
      "Automatic Pressure Pump",
    ],
  },
  {
    id: "filters",
    name: "Filters",
    products: [
      "Sediment Filter 10 Inch",
      "Carbon Filter 10 Inch",
      "Pre Carbon Filter",
      "Post Carbon Filter",
      "RO Membrane 75 GPD",
      "RO Membrane 100 GPD",
      "UF Filter Cartridge",
      "UV Filter Cartridge",
      "Mineral Filter",
      "Alkaline Filter",
      "Copper Filter",
      "Spun Filter Cartridge",
    ],
  },
  {
    id: "spares",
    name: "Spare Parts",
    products: [
      "RO Storage Tank 8L",
      "RO Storage Tank 12L",
      "RO Faucet Chrome",
      "RO Faucet Premium",
      "SMPS Power Supply",
      "Solenoid Valve",
      "Flow Restrictor",
      "Float Valve",
      "Filter Housing",
      "RO Pipe Set",
    ],
  },
];

async function seedProducts() {
  const batch = adminDb.batch();

  let total = 0;

  for (const category of categories) {
    const categoryRef = adminDb
      .collection("categories")
      .doc(category.id);

    batch.set(categoryRef, {
      name: category.name,
      active: true,
    });

    category.products.forEach((name, index) => {
      const productRef = adminDb
        .collection("products")
        .doc(
          `${category.id}-${String(index + 1).padStart(3, "0")}`
        );

      const retailPrice =
        category.id === "purifiers" ? 9000 + index * 650 :
        category.id === "dispensers" ? 4000 + index * 400 :
        category.id === "pumps" ? 1200 + index * 250 :
        category.id === "filters" ? 350 + index * 100 :
        200 + index * 150;

      batch.set(productRef, {
        name,
        sku: `${category.id.toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
        categoryId: category.id,
        description: `${name} designed for reliable water purification and everyday use.`,
        retailPrice,
        wholesalePrice: Math.round(retailPrice * 0.75),
        stock: 50 + index * 5,
        imageUrl: "",
        active: true,
        createdAt: new Date(),
      });

      total++;
    });
  }

  await batch.commit();

  console.log(`Successfully seeded ${total} products.`);
}

seedProducts().catch((error) => {
  console.error("Product seeding failed:", error);
  process.exit(1);
});
