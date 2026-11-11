/**
 * The connector catalogue.
 *
 * Code, not rows, and that is the whole design. What a connector is, what it
 * can reach, and whether it is available at all are decisions that ship with a
 * release and get read in review. If the catalogue were a table, "which
 * systems may this model talk to" would be a value a request could write, and
 * the answer to a safety question would live somewhere nobody reviews. The
 * database holds one thing per connector: whether this member switched it on
 * (chatrestore_connectors).
 *
 * `reach` is written for the member, not for us. Someone deciding whether to
 * connect their calendar is owed a plain sentence about what the model will be
 * able to see, and "integrates with your calendar" is not that sentence.
 *
 * Plain ASCII only, like the rest of this repository.
 */

/**
 * What kind of thing this is. The product owner's words were "plugs, mcps and
 * connectors", which are three real categories and not synonyms:
 *
 *   'tool'      -- something the model can call during a turn.
 *   'mcp'       -- a Model Context Protocol server, which brings its own set
 *                  of tools, so connecting one is a broader grant than
 *                  connecting a single tool.
 *   'data'      -- a source the model may read from.
 *   'escalation'-- a route out of the model to a person. Never optional.
 */
export type ConnectorKind = 'tool' | 'mcp' | 'data' | 'escalation'

export interface Connector {
  /** Stable key. Stored in chatrestore_connectors.key; never renamed. */
  key: string
  name: string
  kind: ConnectorKind
  /** One line on what it is. */
  summary: string
  /** Plain words on exactly what it can see or do, for the member. */
  reach: string
  /**
   * 'available'  -- can be switched on now.
   * 'coming'     -- listed so the catalogue is honest about the shape of it,
   *                 but there is nothing behind it yet and it cannot be
   *                 switched on.
   */
  availability: 'available' | 'coming'
  /**
   * True for a connector that is part of the safety floor rather than a
   * preference. These render as on and cannot be switched off: crisis
   * escalation is never behind a paywall and never behind a toggle either, and
   * a switch that can turn off the route to a human is a switch that will be
   * found by the wrong person on the wrong evening.
   */
  mandatory?: boolean
}

export const CONNECTORS: readonly Connector[] = [
  {
    key: 'scripture-index',
    name: 'Scripture index',
    kind: 'data',
    summary: 'The passage store every citation is checked against.',
    reach:
      'Reads the scripture text only. It sees nothing you have written, and it is what stops the model citing a verse that does not say what it claims.',
    availability: 'available',
    mandatory: true,
  },
  {
    key: 'human-escalation',
    name: 'Human escalation',
    kind: 'escalation',
    summary: 'The route from the model to a trained counsellor.',
    reach:
      'When you escalate, a counsellor sees the conversation you chose to hand over and nothing else. Always on, for everyone, on every tier.',
    availability: 'available',
    mandatory: true,
  },
  {
    key: 'restoration-plan',
    name: 'Restoration plan',
    kind: 'tool',
    summary: 'Lets the model read and add to your day-by-day plan.',
    reach:
      'Reads the plan days you already have and may add a step to them. It does not change anything you have marked done.',
    availability: 'available',
  },
  {
    key: 'collections',
    name: 'Collections',
    kind: 'tool',
    summary: 'Lets the model file a passage or a prayer into your library.',
    reach:
      'Writes to the collections you own, and reads the titles in them so it does not save the same thing twice. It cannot read a collection item it did not write.',
    availability: 'available',
  },
  {
    key: 'journal',
    name: 'Journal',
    kind: 'data',
    summary: 'Gives the model the entries you choose to share.',
    reach:
      'Reads only the entries you tick when you turn this on. Off by default, and turning it off again stops the next turn reading any of them.',
    availability: 'available',
  },
  {
    key: 'calendar',
    name: 'Calendar',
    kind: 'data',
    summary: 'So the model knows when a hard conversation is coming.',
    reach:
      'Reads event titles and times in the next fourteen days. It does not read guests, locations or notes, and it never writes.',
    availability: 'coming',
  },
  {
    key: 'mcp-filesystem',
    name: 'Documents (MCP)',
    kind: 'mcp',
    summary: 'A Model Context Protocol server over documents you point it at.',
    reach:
      'Reads the folders you name and nothing above them. An MCP server brings its own set of tools, so connecting one grants more than a single tool does -- you will be shown that set before it is switched on.',
    availability: 'coming',
  },
  {
    key: 'mcp-custom',
    name: 'Your own MCP server',
    kind: 'mcp',
    summary: 'Bring a server you run yourself.',
    reach:
      'Whatever that server exposes, which is why it is yours to vet. We will show you the tool list it advertises and ask you to confirm it before any turn can call one.',
    availability: 'coming',
  },
] as const

/** A catalogue entry by key, or undefined for a key we do not ship. */
export function connectorFor(key: string): Connector | undefined {
  return CONNECTORS.find((c) => c.key === key)
}

/**
 * Whether this key may be written to chatrestore_connectors.
 *
 * A member can only switch something the catalogue offers and that is not part
 * of the safety floor. Both halves are checked server-side: a 'coming'
 * connector has nothing behind it, so storing a row saying it is on would
 * promise reach that does not exist, and a mandatory one is on regardless, so a
 * row claiming otherwise could only ever be misleading.
 */
export function isSwitchable(key: string): boolean {
  const connector = connectorFor(key)
  return Boolean(connector && connector.availability === 'available' && !connector.mandatory)
}

/** How a kind is labelled in the UI. */
export const CONNECTOR_KIND_LABEL: Record<ConnectorKind, string> = {
  tool: 'Tool',
  mcp: 'MCP server',
  data: 'Data source',
  escalation: 'Safety',
}
