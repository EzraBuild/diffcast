# spring-projects/spring-boot#51903: Support configuring the embedded LDAP listen address

**Summary:** Add spring.ldap.embedded.address to configure the embedded LDAP server's listen address and update client URL generation.

## 1. intro: Configurable embedded LDAP address / Support spring.ldap.embedded.address for listeners

- Add `spring.ldap.embedded.address` so an embedded LDAP server can bind to one address. _[pr]_

## 2. overview: Files changed / Properties, configuration, documentation, and tests

- Changes span properties, connection details, auto-configuration, documentation, and tests. _[pr]_

## 3. code: Properties and Auto-Configuration / Adding address property to embedded LDAP

On screen: h10, rows 4-9

- `EmbeddedLdapProperties` gains an `address` field of type `InetAddress`. _[h10]_

## 4. code: Configuring Listeners / Applying address to LDAP and LDAPS

On screen: h4, rows 4-4, 11-11, 15-15

- `createListenerConfig` applies the address to both LDAP and LDAPS listener configurations. _[h4]_

## 5. code: Connection Details Host / Formatting host and IPv6 addresses

On screen: h7, rows 9-16

- `getHost` returns `localhost` for unset or wildcard addresses, and brackets IPv6 addresses. _[h7]_

## 6. risks: Reviewer Guidance / Check address handling and client URLs

- Verify how wildcard and loopback addresses resolve in client connection URLs. _[h7]_
  - (shown) Verify InetAddress parsing and wildcard address checks. _[h7]_

## 7. test: Testing / Run auto-configuration and connection details tests

- Run the new tests verifying the configured address and URL generation. _[h14, h17]_
  - (shown) Run `EmbeddedLdapAutoConfigurationTests`. _[h14]_
  - (shown) Run `EmbeddedLdapConnectionDetailsTests`. _[h17]_

---

# Judge

Accuracy **3**: The statements are mostly true, but 5.said1 leaves out that loopback is not mapped to localhost. The PR description says it is, and the PR's code and tests show it isn't. Several titles are imprecise, which adds up.

Clarity **4**: The script clearly covers the property, the listener wiring and the URL host logic. The risk scene is vague and never names the loopback and zone-ID discrepancy.

Left out: The code does not do what the PR description says for loopback and zone IDs: loopback addresses are written into the URL (127.0.0.1, [0:0:0:0:0:0:0:1]), not mapped to localhost. The zone '%' is not encoded as %25 (the test expects %5). The script never mentions this mismatch.

- **imprecise** (2.title) "Files changed / Properties, configuration, documentation, and tests"
  Files changed include properties, auto-configuration, connection details, docs and tests; 'configuration' is vague but roughly fine. Minor.
- **imprecise** (3.title) "Properties and Auto-Configuration / Adding address property to embedded LDAP"
  Scene shows only h10 (properties); auto-configuration is not in that hunk.
- **imprecise** (5.title) "Connection Details Host / Formatting host and IPv6 addresses"
  getHost formats hosts and brackets IPv6, fine, but it also handles localhost fallback; acceptable. Minor.
- **imprecise** (5.said1) "`getHost` returns `localhost` for unset or wildcard addresses, and brackets IPv6 addresses."
  getHost returns localhost for null or any-local (wildcard) addresses and brackets IPv6, true. But loopback addresses are NOT mapped to localhost: they are written into the URL (tests: ldap://127.0.0.1). The PR description claims loopback keeps localhost, which the code contradicts; the statement omits this.
- **imprecise** (6.title) "Reviewer Guidance / Check address handling and client URLs"
  Fine as guidance, but 'wildcard and loopback' resolution is the very point where the code and the PR description disagree.
- **imprecise** (6.shown1) "Verify InetAddress parsing and wildcard address checks."
  'InetAddress parsing' is done by Spring binding, not in the diff; wildcard check is isAnyLocalAddress in h7.
