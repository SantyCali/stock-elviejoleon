import { useEffect, useMemo, useState } from 'react';
import { getCachedProviders, subscribeProviders } from '../services/providerService';

// Orden de categorías y artículos que el jefe arma a mano en "Ordenar".
//
// Se guarda en el documento del proveedor:
//   categoryOrder: ['Gaseosas', 'Jugos', ...]   (nombres de categoría)
//   productOrder:  ['id1', 'id2', ...]          (ids de artículo, todos juntos)
// Dentro de cada categoría manda la posición en productOrder. Lo que no esté en
// la lista (categorías o artículos nuevos) va al final, en orden alfabético,
// que es como estaba todo antes de que existiera el orden a mano.

const EMPTY_ORDER = { categoryOrder: [], productOrder: [] };

export function getSortOrder(provider) {
  if (!provider) return EMPTY_ORDER;
  return {
    categoryOrder: Array.isArray(provider.categoryOrder) ? provider.categoryOrder : [],
    productOrder: Array.isArray(provider.productOrder) ? provider.productOrder : [],
  };
}

function rankMap(list) {
  const map = new Map();
  list.forEach((value, index) => {
    if (!map.has(value)) map.set(value, index);
  });
  return map;
}

function compareByRank(rank, keyA, keyB, nameA, nameB) {
  const ra = rank.has(keyA) ? rank.get(keyA) : Infinity;
  const rb = rank.has(keyB) ? rank.get(keyB) : Infinity;
  if (ra !== rb) return ra - rb;
  return String(nameA || '').localeCompare(String(nameB || ''));
}

export function sortCategoryNames(names, sortOrder = EMPTY_ORDER) {
  const rank = rankMap(sortOrder.categoryOrder || []);
  return [...names].sort((a, b) => compareByRank(rank, a, b, a, b));
}

// Agrupa por categoría y ordena según el orden del proveedor.
// Devuelve [{ category, items }].
export function groupByCategory(
  items,
  sortOrder = EMPTY_ORDER,
  {
    getId = (item) => item.id,
    getName = (item) => item.name,
    getCategory = (item) => item.category?.trim() || 'Sin categoría',
  } = {}
) {
  const groups = {};
  (items || []).forEach((item) => {
    const category = getCategory(item);
    if (!groups[category]) groups[category] = [];
    groups[category].push(item);
  });

  const productRank = rankMap(sortOrder.productOrder || []);

  return sortCategoryNames(Object.keys(groups), sortOrder).map((category) => ({
    category,
    items: groups[category].sort((a, b) =>
      compareByRank(productRank, getId(a), getId(b), getName(a), getName(b))
    ),
  }));
}

// Para los ítems de pedidos y de stock, que guardan productId / productName.
export const ORDER_ITEM_FIELDS = {
  getId: (item) => item.productId,
  getName: (item) => item.productName,
};

// Orden en vivo de un proveedor: se actualiza solo cuando alguien lo cambia.
export function useProviderSortOrder(providerId) {
  const [provider, setProvider] = useState(
    () => (getCachedProviders() || []).find((p) => p.id === providerId) || null
  );

  useEffect(() => {
    if (!providerId) return undefined;
    return subscribeProviders((list) => {
      const found = (list || []).find((p) => p.id === providerId) || null;
      setProvider((prev) => (prev === found ? prev : found));
    });
  }, [providerId]);

  return useMemo(() => getSortOrder(provider), [provider]);
}
