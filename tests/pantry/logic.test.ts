import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type { Ingredient } from '../../src/types/catalog';
import type { HouseholdProduct } from '../../src/types/householdProduct';
import {
  buildIngredientNameIndex,
  getHouseholdProductShoppingQuantity,
  identifyHouseholdProduct,
  isBelowReorderThreshold,
  mergeStockQuantity,
} from '../../src/services/householdProductLogic';

const egg = {
  id: 'egg', aliases: ['uovo', 'uova'], name: 'Uovo', type: 'uova', tags: [], edible_alone: true,
  default_amount: 50, default_unit: 'g', purchase_amount: 6, purchase_unit: 'pezzo',
  density_g_per_ml: null, nutrients: {}, created_at: 1, updated_at: 1,
} as Ingredient;

describe('identità prodotti di famiglia', () => {
  it('unifica nome catalogo e alias, mantenendo chiave stabile tra dispositivi', () => {
    const index = buildIngredientNameIndex([egg]);
    assert.deepEqual(identifyHouseholdProduct('uova', index), {
      id: 'hp-ingredient%3Aegg', product_key: 'ingredient:egg', ingredient_id: 'egg', name: 'Uovo',
    });
    assert.deepEqual(identifyHouseholdProduct('Pasta integrale', index), {
      id: 'hp-custom%3Apast%20integral', product_key: 'custom:past integral', ingredient_id: null, name: 'Pasta integrale',
    });
  });
});

describe('avvisi e somme quantità dispensa', () => {
  const base: HouseholdProduct = {
    id: 'egg', product_key: 'ingredient:egg', ingredient_id: 'egg', name: 'Uovo', category: 'CAT_SHOPPING_BANCO_FRIGO',
    in_pantry: true, quantity: 1, unit: 'pezzo', threshold_amount: null, threshold_unit: '',
    shopping_add_count: 0, pantry_add_count: 0, last_shopping_added_at: null, last_pantry_added_at: null,
    created_at: 1, updated_at: 1,
  };

  it('segnala una quantità inferiore alla quantità consigliata e non segnala unità incompatibili', () => {
    assert.equal(isBelowReorderThreshold(base, 6, 'pezzi'), true);
    assert.equal(isBelowReorderThreshold({ ...base, quantity: 6 }, 6, 'pezzo'), false);
    assert.equal(isBelowReorderThreshold({ ...base, quantity: null }, 6, 'pezzo'), false);
    assert.equal(isBelowReorderThreshold({ ...base, unit: 'g' }, 6, 'pezzo'), false);
  });

  it('somma quantità in unità confrontabili e marca sconosciuta una conversione ambigua', () => {
    assert.deepEqual(mergeStockQuantity({ quantity: 1, unit: 'pezzo' }, { quantity: 6, unit: 'pezzi' }), {
      quantity: 7, unit: 'pezzo',
    });
    assert.deepEqual(mergeStockQuantity({ quantity: 1, unit: 'kg' }, { quantity: 500, unit: 'g' }), {
      quantity: 1.5, unit: 'kg',
    });
    assert.deepEqual(mergeStockQuantity({ quantity: 1, unit: 'confezione' }, { quantity: 250, unit: 'g' }), {
      quantity: null, unit: '',
    });
  });
});

describe('quantità dei suggerimenti da ricomprare', () => {
  it('usa la stessa quantità dell’aggiunta alla spesa e ricade sulla soglia se manca il formato di acquisto', () => {
    assert.deepEqual(getHouseholdProductShoppingQuantity({
      purchase_amount: 6,
      purchase_unit: 'bottiglia',
      threshold_amount: 1,
      threshold_unit: 'l',
    }), { amount: 6, unit: 'bottiglia' });

    assert.deepEqual(getHouseholdProductShoppingQuantity({
      purchase_amount: 1,
      purchase_unit: '',
      threshold_amount: 6,
      threshold_unit: 'pezzo',
    }), { amount: 1, unit: '' });

    assert.deepEqual(getHouseholdProductShoppingQuantity({
      purchase_amount: null,
      purchase_unit: '',
      threshold_amount: 1,
      threshold_unit: 'l',
    }), { amount: 1, unit: 'l' });

    assert.deepEqual(getHouseholdProductShoppingQuantity({
      purchase_amount: null,
      purchase_unit: '',
      threshold_amount: null,
      threshold_unit: '',
    }), { amount: null, unit: '' });
  });
});
