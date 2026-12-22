// Siteglade Managed Backend — agent-facing schema DSL.
//
// This is the ONLY surface a generated site uses to describe its data model. A
// site declares its model in a single file, e.g.:
//
//   // src/lib/siteglade/schema.ts
//   import { defineSchema, entity, text, boolean, timestamp, enumField } from './schema-dsl';
//
//   export default defineSchema({
//     todos: entity(
//       {
//         title: text().required(),
//         notes: text(),
//         done: boolean().default(false),
//         due_at: timestamp(),
//         priority: enumField(['low', 'medium', 'high']).default('medium'),
//       },
//       { visibility: 'owner' }, // private per end-user (default)
//     ),
//   });
//
// The platform reads this file, evaluates the default export to a plain
// `SchemaSpec`, and validates it with the zod gate in ./schema-spec before it is
// allowed near the database. The DSL itself has NO runtime dependencies (only
// type imports), so this file and ./schema-types can be shipped verbatim into a
// generated site and type-checked there.
//
// What the DSL deliberately CANNOT express: raw SQL, expressions, platform
// columns (id / tenant_id / owner_id / created_at / updated_at), RLS policies,
// or anything else security-relevant. Those are added and enforced by the
// platform, so isolation never depends on what the agent declares here.

import {
	SCHEMA_SPEC_VERSION,
	type EntitySpec,
	type FieldDefault,
	type FieldSpec,
	type FieldType,
	type SchemaSpec,
	type Visibility,
} from './schema-types';

/** A chainable builder for a single field. Produced by the field factories. */
export class FieldBuilder {
	/** @internal */ readonly _type: FieldType;
	private _required = false;
	private _unique = false;
	private _default?: FieldDefault;
	private _hasDefault = false;
	private _label?: string;
	private _enumValues?: string[];
	private _reference?: string;

	constructor(
		type: FieldType,
		opts?: { enumValues?: readonly string[]; reference?: string },
	) {
		this._type = type;
		if (opts?.enumValues) this._enumValues = [...opts.enumValues];
		if (opts?.reference) this._reference = opts.reference;
	}

	/** Mark the field as required (NOT NULL / must be present). */
	required(): this {
		this._required = true;
		return this;
	}

	/** Mark the field as optional (the default). */
	optional(): this {
		this._required = false;
		return this;
	}

	/** Enforce uniqueness of this field within the tenant. */
	unique(): this {
		this._unique = true;
		return this;
	}

	/** Provide a literal default value (scalar only). */
	default(value: FieldDefault): this {
		this._default = value;
		this._hasDefault = true;
		return this;
	}

	/** Set a human-friendly label (used for generated UI/typings only). */
	label(text: string): this {
		this._label = text;
		return this;
	}

	/** @internal Build the serializable field spec. Called by `entity()`. */
	__build(name: string): FieldSpec {
		const spec: FieldSpec = {
			name,
			type: this._type,
			required: this._required,
			unique: this._unique,
		};
		if (this._hasDefault) spec.default = this._default;
		if (this._enumValues) spec.enumValues = [...this._enumValues];
		if (this._reference) spec.reference = this._reference;
		if (this._label) spec.label = this._label;
		return spec;
	}
}

// ---------------------------------------------------------------------------
// Field factories. One per supported type.
// ---------------------------------------------------------------------------

/** Short single-line string. */
export function text(): FieldBuilder {
	return new FieldBuilder('text');
}

/** Multi-line / large string. */
export function longtext(): FieldBuilder {
	return new FieldBuilder('longtext');
}

/** Floating-point number. */
export function number(): FieldBuilder {
	return new FieldBuilder('number');
}

/** Whole number. */
export function integer(): FieldBuilder {
	return new FieldBuilder('integer');
}

/** Boolean true/false. */
export function boolean(): FieldBuilder {
	return new FieldBuilder('boolean');
}

/** Calendar date (no time component). */
export function date(): FieldBuilder {
	return new FieldBuilder('date');
}

/** Instant in time (stored as timestamptz). */
export function timestamp(): FieldBuilder {
	return new FieldBuilder('timestamp');
}

/** UUID value. */
export function uuid(): FieldBuilder {
	return new FieldBuilder('uuid');
}

/** Arbitrary nested JSON value. */
export function json(): FieldBuilder {
	return new FieldBuilder('json');
}

/** One of a fixed set of string values. */
export function enumField(values: readonly string[]): FieldBuilder {
	return new FieldBuilder('enum', { enumValues: values });
}

/** Reference to a row id in another declared entity. */
export function reference(entityName: string): FieldBuilder {
	return new FieldBuilder('reference', { reference: entityName });
}

/**
 * A stored file PATH (Siteglade Storage). Pure readability sugar: aliases text()
 * with a UI label. Store the path returned by <FileUpload>, never a signed URL.
 */
export function fileRef(): FieldBuilder {
	return new FieldBuilder('text').label('File');
}

/**
 * A stored image PATH (Siteglade Storage). Pure readability sugar: aliases text()
 * with a UI label. Resolve a fresh URL at render with <UploadedImage path={...} />.
 */
export function imageRef(): FieldBuilder {
	return new FieldBuilder('text').label('Image');
}

// ---------------------------------------------------------------------------
// Entity + schema builders.
// ---------------------------------------------------------------------------

export interface EntityOptions {
	/** Row visibility within the tenant. Defaults to 'owner' (private). */
	visibility?: Visibility;
	/**
	 * Let a signed-OUT visitor CREATE rows — the waitlist / contact / newsletter
	 * form on a public page, where the person filling it in has no account.
	 *
	 * Without this, `db.create()` from a logged-out visitor is rejected with
	 * "Not signed in." (every data write is owner-scoped by default), which is what
	 * turns a perfectly good landing-page form into "Something went wrong".
	 *
	 * It grants WRITES ONLY. A stranger's submission has NO owner, so it can never
	 * be read, edited or deleted through the data API — NOT even by a signed-in
	 * user, and NOT via `visibility: 'tenant'` (that scope only ever shared rows
	 * that HAVE an owner, e.g. group-chat/feed posts; do not add it to a public
	 * form — it never let the operator read submissions, only every other
	 * self-registered visitor). To act on submissions, notify the operator by email
	 * (email.subscribe / a notification template / broadcast — see the
	 * transactional-email skill), not by reading the rows back.
	 *
	 *   entity({ email: text().required() }, { publicWrite: true })
	 */
	publicWrite?: boolean;
	/** Human-friendly label for generated UI/typings. */
	label?: string;
}

/** A chainable builder for a single entity. Produced by `entity()`. */
export class EntityBuilder {
	constructor(
		private readonly fields: Record<string, FieldBuilder>,
		private readonly opts: EntityOptions = {},
	) {}

	/** @internal Build the serializable entity spec. Called by `defineSchema()`. */
	__build(name: string): EntitySpec {
		const spec: EntitySpec = {
			name,
			visibility: this.opts.visibility ?? 'owner',
			fields: Object.entries(this.fields).map(([fieldName, builder]) =>
				builder.__build(fieldName),
			),
		};
		if (this.opts.label) spec.label = this.opts.label;
		if (this.opts.publicWrite) spec.publicWrite = true;
		return spec;
	}
}

/**
 * Declare an entity (a "type of thing" your app stores). The keys of `fields`
 * become the field names; the values are built with the field factories above.
 */
export function entity(
	fields: Record<string, FieldBuilder>,
	opts?: EntityOptions,
): EntityBuilder {
	return new EntityBuilder(fields, opts);
}

/**
 * Declare the full data model for a site. The keys become entity names. Returns
 * a plain, serializable `SchemaSpec` (validated server-side by ./schema-spec).
 */
export function defineSchema(
	entities: Record<string, EntityBuilder>,
): SchemaSpec {
	return {
		version: SCHEMA_SPEC_VERSION,
		entities: Object.entries(entities).map(([name, builder]) =>
			builder.__build(name),
		),
	};
}

export type { SchemaSpec, Visibility } from './schema-types';
