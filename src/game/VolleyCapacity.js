export function hasVolleyCapacity(group, count) {
  if (!group || !Number.isFinite(group.maxSize) || group.maxSize < 0) return true;
  return group.maxSize - group.getLength() >= count;
}
