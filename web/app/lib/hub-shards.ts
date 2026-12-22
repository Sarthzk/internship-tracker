/** One Durable Object holds at most 32,768 sockets, so open tabs are spread over several. */
export const HUB_SHARDS = 8;
export const hubName = (shard: number) => `shard-${shard}`;
