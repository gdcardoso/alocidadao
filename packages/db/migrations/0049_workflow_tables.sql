-- Workflow de postos: evolução de departments para posto, catálogo global de templates,
-- workflows versionados por prefeitura, instâncias de ocorrência e histórico de etapas.

CREATE TYPE "public"."department_kind" AS ENUM('central', 'regular');--> statement-breakpoint
CREATE TYPE "public"."workflow_version_status" AS ENUM('draft', 'published', 'archived');--> statement-breakpoint
CREATE TYPE "public"."workflow_step_type" AS ENUM('review', 'field', 'citizen', 'final');--> statement-breakpoint
CREATE TYPE "public"."workflow_transition_trigger" AS ENUM(
  'manual', 'field_complete', 'field_impediment', 'citizen_confirm', 'citizen_contest', 'auto_timeout'
);--> statement-breakpoint
CREATE TYPE "public"."workflow_event_kind" AS ENUM('enter', 'transition', 'reclassify', 'version_migrate');--> statement-breakpoint

ALTER TABLE "departments" ADD COLUMN "kind" "department_kind" DEFAULT 'regular' NOT NULL;--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "active" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "departments" ADD COLUMN "description" text;--> statement-breakpoint
CREATE UNIQUE INDEX "departments_one_central_per_tenant_idx"
  ON "departments" USING btree ("tenant_id") WHERE "kind" = 'central';--> statement-breakpoint

CREATE TABLE "workflow_templates" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" text NOT NULL,
  "description" text,
  "suggested_category" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workflow_templates_name_unique" UNIQUE("name")
);--> statement-breakpoint

CREATE TABLE "workflow_template_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "template_id" uuid NOT NULL REFERENCES "public"."workflow_templates"("id") ON DELETE cascade,
  "version_number" integer NOT NULL,
  "definition" jsonb NOT NULL,
  "published_by" uuid REFERENCES "public"."users"("id"),
  "published_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workflow_template_versions_template_id_version_number_unique"
    UNIQUE("template_id", "version_number")
);--> statement-breakpoint

CREATE TABLE "workflows" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id"),
  "name" text NOT NULL,
  "description" text,
  "is_default" boolean DEFAULT false NOT NULL,
  "source_template_version_id" uuid REFERENCES "public"."workflow_template_versions"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workflows_tenant_id_id_unique" UNIQUE("tenant_id", "id"),
  CONSTRAINT "workflows_tenant_id_name_unique" UNIQUE("tenant_id", "name")
);--> statement-breakpoint
CREATE UNIQUE INDEX "workflows_one_default_per_tenant_idx"
  ON "workflows" USING btree ("tenant_id") WHERE "is_default" = true;--> statement-breakpoint

CREATE TABLE "workflow_versions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id"),
  "workflow_id" uuid NOT NULL,
  "version_number" integer NOT NULL,
  "status" "workflow_version_status" DEFAULT 'draft' NOT NULL,
  "published_by" uuid REFERENCES "public"."users"("id"),
  "published_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workflow_versions_tenant_id_id_unique" UNIQUE("tenant_id", "id"),
  CONSTRAINT "workflow_versions_tenant_id_workflow_id_version_number_unique"
    UNIQUE("tenant_id", "workflow_id", "version_number"),
  CONSTRAINT "workflow_versions_tenant_id_workflow_id_workflows_tenant_id_id_fk"
    FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "public"."workflows"("tenant_id", "id")
);--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_versions_one_draft_idx"
  ON "workflow_versions" USING btree ("tenant_id", "workflow_id") WHERE "status" = 'draft';--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_versions_one_published_idx"
  ON "workflow_versions" USING btree ("tenant_id", "workflow_id") WHERE "status" = 'published';--> statement-breakpoint

CREATE TABLE "workflow_steps" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id"),
  "version_id" uuid NOT NULL,
  "key" text NOT NULL,
  "name" text NOT NULL,
  "step_type" "workflow_step_type" NOT NULL,
  "department_id" uuid,
  "use_category_department" boolean DEFAULT false NOT NULL,
  "public_status" "request_status" NOT NULL,
  "sla_days" integer,
  "is_initial" boolean DEFAULT false NOT NULL,
  "visible_to_citizen" boolean DEFAULT false NOT NULL,
  "position" jsonb,
  "sort_order" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "workflow_steps_tenant_id_id_unique" UNIQUE("tenant_id", "id"),
  CONSTRAINT "workflow_steps_tenant_id_version_id_key_unique" UNIQUE("tenant_id", "version_id", "key"),
  CONSTRAINT "workflow_steps_tenant_id_version_id_fk"
    FOREIGN KEY ("tenant_id", "version_id")
    REFERENCES "public"."workflow_versions"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "workflow_steps_tenant_id_department_id_fk"
    FOREIGN KEY ("tenant_id", "department_id")
    REFERENCES "public"."departments"("tenant_id", "id"),
  CONSTRAINT "workflow_steps_sla_days_check" CHECK ("sla_days" IS NULL OR "sla_days" > 0),
  CONSTRAINT "workflow_steps_station_type_check"
    CHECK ("step_type" NOT IN ('citizen', 'final') OR ("department_id" IS NULL AND NOT "use_category_department"))
);--> statement-breakpoint
CREATE INDEX "workflow_steps_tenant_id_version_id_index"
  ON "workflow_steps" USING btree ("tenant_id", "version_id");--> statement-breakpoint
CREATE INDEX "workflow_steps_tenant_id_department_id_index"
  ON "workflow_steps" USING btree ("tenant_id", "department_id");--> statement-breakpoint

CREATE TABLE "workflow_transitions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id"),
  "version_id" uuid NOT NULL,
  "from_step_id" uuid NOT NULL,
  "to_step_id" uuid NOT NULL,
  "key" text NOT NULL,
  "label" text NOT NULL,
  "trigger" "workflow_transition_trigger" DEFAULT 'manual' NOT NULL,
  "allowed_actors" text[] NOT NULL,
  "requirements" jsonb DEFAULT '{"comment":false,"reason":false,"photo":false,"team":false,"dueDate":false}'::jsonb NOT NULL,
  "visible_to_citizen" boolean DEFAULT false NOT NULL,
  "auto_after_days" integer,
  "sort_order" integer DEFAULT 0 NOT NULL,
  CONSTRAINT "workflow_transitions_tenant_id_id_unique" UNIQUE("tenant_id", "id"),
  CONSTRAINT "workflow_transitions_tenant_id_version_id_from_step_id_key_unique"
    UNIQUE("tenant_id", "version_id", "from_step_id", "key"),
  CONSTRAINT "workflow_transitions_tenant_id_version_id_fk"
    FOREIGN KEY ("tenant_id", "version_id")
    REFERENCES "public"."workflow_versions"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "workflow_transitions_tenant_id_from_step_id_fk"
    FOREIGN KEY ("tenant_id", "from_step_id")
    REFERENCES "public"."workflow_steps"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "workflow_transitions_tenant_id_to_step_id_fk"
    FOREIGN KEY ("tenant_id", "to_step_id")
    REFERENCES "public"."workflow_steps"("tenant_id", "id") ON DELETE cascade,
  CONSTRAINT "workflow_transitions_auto_after_days_check"
    CHECK ("auto_after_days" IS NULL OR "auto_after_days" > 0)
);--> statement-breakpoint
CREATE INDEX "workflow_transitions_tenant_id_version_id_from_step_id_index"
  ON "workflow_transitions" USING btree ("tenant_id", "version_id", "from_step_id");--> statement-breakpoint

ALTER TABLE "categories" ADD COLUMN "workflow_id" uuid;--> statement-breakpoint
ALTER TABLE "categories" ADD CONSTRAINT "categories_tenant_id_workflow_id_workflows_tenant_id_id_fk"
  FOREIGN KEY ("tenant_id", "workflow_id") REFERENCES "public"."workflows"("tenant_id", "id");--> statement-breakpoint

CREATE TABLE "occurrence_workflows" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id"),
  "occurrence_id" uuid NOT NULL,
  "version_id" uuid NOT NULL,
  "current_step_id" uuid NOT NULL,
  "current_department_id" uuid,
  "step_due_at" timestamp with time zone,
  "entered_at" timestamp with time zone DEFAULT now() NOT NULL,
  "closed_at" timestamp with time zone,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "occurrence_workflows_tenant_id_id_unique" UNIQUE("tenant_id", "id"),
  CONSTRAINT "occurrence_workflows_tenant_id_occurrence_id_fk"
    FOREIGN KEY ("tenant_id", "occurrence_id") REFERENCES "public"."occurrences"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "occurrence_workflows_tenant_id_version_id_fk"
    FOREIGN KEY ("tenant_id", "version_id") REFERENCES "public"."workflow_versions"("tenant_id", "id"),
  CONSTRAINT "occurrence_workflows_tenant_id_current_step_id_fk"
    FOREIGN KEY ("tenant_id", "current_step_id") REFERENCES "public"."workflow_steps"("tenant_id", "id"),
  CONSTRAINT "occurrence_workflows_tenant_id_current_department_id_fk"
    FOREIGN KEY ("tenant_id", "current_department_id") REFERENCES "public"."departments"("tenant_id", "id")
);--> statement-breakpoint
CREATE UNIQUE INDEX "occurrence_workflows_one_active_idx"
  ON "occurrence_workflows" USING btree ("tenant_id", "occurrence_id") WHERE "closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "occurrence_workflows_station_queue_idx"
  ON "occurrence_workflows" USING btree ("tenant_id", "current_department_id", "step_due_at")
  WHERE "closed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "occurrence_workflows_version_active_idx"
  ON "occurrence_workflows" USING btree ("tenant_id", "version_id", "current_step_id")
  WHERE "closed_at" IS NULL;--> statement-breakpoint

CREATE TABLE "occurrence_step_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "tenant_id" uuid NOT NULL REFERENCES "public"."tenants"("id"),
  "instance_id" uuid NOT NULL,
  "occurrence_id" uuid NOT NULL,
  "from_step_id" uuid,
  "to_step_id" uuid,
  "from_department_id" uuid,
  "to_department_id" uuid,
  "transition_id" uuid,
  "transition_key" text,
  "event_kind" "workflow_event_kind" NOT NULL,
  "actor_user_id" uuid REFERENCES "public"."users"("id"),
  "comment" text,
  "visible_to_citizen" boolean DEFAULT false NOT NULL,
  "details" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "occurrence_step_events_tenant_id_instance_id_fk"
    FOREIGN KEY ("tenant_id", "instance_id") REFERENCES "public"."occurrence_workflows"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "occurrence_step_events_tenant_id_occurrence_id_fk"
    FOREIGN KEY ("tenant_id", "occurrence_id") REFERENCES "public"."occurrences"("tenant_id", "id") ON DELETE CASCADE,
  CONSTRAINT "occurrence_step_events_tenant_id_from_step_id_fk"
    FOREIGN KEY ("tenant_id", "from_step_id") REFERENCES "public"."workflow_steps"("tenant_id", "id"),
  CONSTRAINT "occurrence_step_events_tenant_id_to_step_id_fk"
    FOREIGN KEY ("tenant_id", "to_step_id") REFERENCES "public"."workflow_steps"("tenant_id", "id"),
  CONSTRAINT "occurrence_step_events_tenant_id_from_department_id_fk"
    FOREIGN KEY ("tenant_id", "from_department_id") REFERENCES "public"."departments"("tenant_id", "id"),
  CONSTRAINT "occurrence_step_events_tenant_id_to_department_id_fk"
    FOREIGN KEY ("tenant_id", "to_department_id") REFERENCES "public"."departments"("tenant_id", "id"),
  CONSTRAINT "occurrence_step_events_tenant_id_transition_id_fk"
    FOREIGN KEY ("tenant_id", "transition_id") REFERENCES "public"."workflow_transitions"("tenant_id", "id")
);--> statement-breakpoint
CREATE INDEX "occurrence_step_events_occurrence_idx"
  ON "occurrence_step_events" USING btree ("tenant_id", "occurrence_id", "created_at");--> statement-breakpoint
CREATE INDEX "occurrence_step_events_instance_idx"
  ON "occurrence_step_events" USING btree ("tenant_id", "instance_id", "created_at");
