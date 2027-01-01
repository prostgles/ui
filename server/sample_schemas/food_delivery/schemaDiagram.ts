import type { SchemaConfig } from "@prostgles/app";

const positions = {
  users: {
    x: -1184,
    y: -638,
  },
  orders: {
    x: -430,
    y: -1052,
  },
  routes: {
    x: -115,
    y: -240,
  },
  ratings: {
    x: -418,
    y: -454,
  },
  v_riders: {
    x: 632,
    y: 880,
  },
  addresses: {
    x: -1159,
    y: -1031,
  },
  customers: {
    x: 958,
    y: -464,
  },
  menu_items: {
    x: -412,
    y: -186,
  },
  user_types: {
    x: -1175,
    y: -263,
  },
  _menu_items: {
    x: 690,
    y: -123,
  },
  order_items: {
    x: -61,
    y: -896,
  },
  restaurants: {
    x: -765,
    y: -564,
  },
  order_updates: {
    x: -71,
    y: -1166,
  },
  v_restaurants: {
    x: 272,
    y: 880,
  },
  customers_info: {
    x: 873,
    y: 642,
  },
  user_addresses: {
    x: -760,
    y: -1135,
  },
  hygiene_ratings: {
    x: -123,
    y: -33,
  },
  spatial_ref_sys: {
    x: 970,
    y: 880,
  },
  geometry_columns: {
    x: 404,
    y: 597,
  },
  geography_columns: {
    x: 683,
    y: 389,
  },
  order_status_types: {
    x: -768,
    y: -941,
  },
  customers_info_view: {
    x: -40,
    y: 880,
  },
  restaurant_managers: {
    x: -429,
    y: -627,
  },
  delivery_status_types: {
    x: -115,
    y: -413,
  },
  delivery_status_changes: {
    x: -71,
    y: -617,
  },
  '"london_restaurants.geojson"': {
    x: 970,
    y: 60,
  },
};

const transform = {
  scale: 0.541,
  translate: { x: 685.5, y: 664.5 },
};

export default {
  positions,
  transform,
} satisfies SchemaConfig["schemaDiagram"];
