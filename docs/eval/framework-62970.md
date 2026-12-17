# laravel/framework#62970: [13.x] Restore automatic eager loading for unserialized collections

**Summary:** Adds a `__wakeup` method to the Eloquent `Collection` that re-attaches the relation autoload callback to its models after unserialization. With automatic eager loading enabled, a collection read back from a serializing cache store now loads relations in a single batched query instead of N+1.

## 1. intro: Eager loading survives the cache / Automatic eager loading for unserialized collections

- Eloquent collections now restore automatic eager loading after they are unserialized. _[pr, h1]_
- Before, reading a cached collection back from a serializing store caused N+1 queries instead of 1 batched query. _[pr]_

## 2. code: A new `__wakeup` on `Collection` / Re-attaches the autoload callback

On screen: h1, rows 10-10, 12-14, 16-22

- The change adds a `__wakeup` method to the Eloquent `Collection`. _[h1]_
- If automatic eager loading is off, it returns early. _[h1]_
- Otherwise, each item that is a `Model` gets the autoload callback, tied to this collection. _[h1]_

## 3. code: Test: cached posts / Comments load in 1 query

On screen: h3, rows 12-16, 18-24

- The first test reads posts back from a serializing `ArrayStore`. _[h3]_
- Looping over their comments must log exactly 1 query. _[h3]_

## 4. code: Test: nested relations / Likes through already loaded comments

On screen: h3, rows 39-43, 45-53

- The nested test caches posts with `comments` already loaded. _[h3]_
- Reading `likes` on each comment must also take 1 query. _[h3]_

## 5. risks: What to check / Setting is read at unserialize time

- Check the timing: `__wakeup` reads the global setting when the collection is unserialized, not when it was cached. _[h1]_
  - (shown) `__wakeup` uses the global setting at unserialize time, not at cache time. _[h1]_
  - (shown) The added tests do not cover unserializing with automatic eager loading off. _[h1, h3]_
  - (shown) Items that are not a `Model` are skipped; the added tests do not cover this. _[h1, h3]_

## 6. test: How to test it / Count the queries after a cache read

- To try it, run `EloquentModelRelationAutoloadTest` and watch the query counts. _[h3]_
  - (shown) Run `EloquentModelRelationAutoloadTest`. _[h3]_
  - (shown) Enable `automaticallyEagerLoadRelationships`, then cache `Post::get()` in a serializing store. _[h3]_
  - (shown) Read it back, loop over `comments`, and confirm the log shows 1 query. _[h3]_

---

# Judge

Accuracy **5**: Every statement matches the diff. The __wakeup early return, the Model instanceof check, autoloadRelationsUsing($callback, $this), the serializing ArrayStore tests, the 1-query assertions and the untested cases are all accurate.

Clarity **4**: A reviewer would learn what changed, why, and where to look. The script never explains why the callback is lost, which is that serialization drops it. It also skips what the callback does, which is calling loadMissingRelationshipChain.

Left out: Nothing major. It could mention that the callback delegates to loadMissingRelationshipChain, and that the cause is that serialization drops the autoload callback.

