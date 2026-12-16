/**
 * The "Setup check" list: plain-English statements of how the hub read the CRM,
 * so a wrong layout name or field is visible instead of silently skewing figures.
 */
import type { HubConfig } from "../config/hub";
import { preferredContactField } from "./calendar";
import { fmtDate } from "./format";
import { fieldLabel, funnelStart, resolveAccess, type HubModel, type SalesTeam } from "./logic";
import type { HubData, Viewer } from "./types";

export type CheckLevel = "ok" | "info" | "warn" | "problem";

export interface Check {
  level: CheckLevel;
  title: string;
  detail: string;
}

function quoted(values: string[]): string {
  return values.map((value) => `"${value}"`).join(", ");
}

/**
 * viewer is the signed-in Zoho user, or the made-up user chosen in the preview.
 * team is the sales team as worked out from the settings, when known.
 */
export function buildChecks(
  data: HubData,
  model: HubModel,
  config: HubConfig,
  viewer: Viewer | null,
  team: Pick<SalesTeam, "people" | "leftOut" | "notFound"> | null = null,
): Check[] {
  const { diagnostics } = model;
  const tasksLeftOut = team?.leftOut ?? [];
  const teamListed = config.team.some((entry) => entry.trim() !== "");
  const { totals } = diagnostics;
  const checks: Check[] = [];
  const count = (value: number) => value.toLocaleString("en-GB");

  if (data.preview) {
    checks.push({
      level: "warn",
      title: "Sample data only",
      detail:
        "This page was opened outside Zoho, so every lead, task and figure shown is made up. Only the team's first names are real; nothing else reflects the real CRM.",
    });
  } else {
    checks.push({ level: "ok", title: "Connected to Zoho", detail: "Using your Zoho CRM session." });
  }

  if (viewer) {
    checks.push({
      level: "ok",
      title: `${data.preview ? "Previewing as" : "Signed in as"} ${viewer.name || viewer.email || "an unnamed user"}`,
      detail: `Zoho role "${viewer.roleName || "not set"}", profile "${viewer.profileName || "not set"}". ${
        resolveAccess(viewer, config).reason
      }`,
    });
  } else {
    checks.push({
      level: "problem",
      title: "Zoho did not say who is signed in",
      detail: "Without it the hub can't tell whose leads and tasks to show, so it shows none.",
    });
  }

  if (data.tasksError && data.tasks.length === 0) {
    checks.push({
      level: "warn",
      title: "Tasks could not be loaded",
      detail: `Zoho returned: ${data.tasksError}. The Tasks tab is empty; lead figures are not affected.`,
    });
  } else if (data.tasksTruncated) {
    checks.push({
      level: "warn",
      title: "Not all tasks were loaded",
      detail: `Loaded the ${count(data.tasks.length)} most recent tasks, then stopped${
        data.tasksError ? ` (${data.tasksError})` : " at the safety limit"
      }. Task figures are incomplete.`,
    });
  } else {
    checks.push({
      level: "ok",
      title: `Loaded ${count(data.tasks.length)} tasks`,
      detail: `Every record in the ${config.tasks.module} module that your user can see.`,
    });
  }
  if (tasksLeftOut.length > 0) {
    checks.push({
      level: "info",
      title: `${count(tasksLeftOut.reduce((sum, owner) => sum + owner.tasks, 0))} tasks owned by other teams are left out`,
      detail: `Only tasks owned by ${teamListed ? "the sales team" : "someone who owns a sales lead"} are shown. Left out: ${tasksLeftOut
        .map((owner) => `${owner.name} (${count(owner.tasks)})`)
        .join(", ")}.`,
    });
  }

  if (totals.records === 0) {
    checks.push({
      level: "problem",
      title: "No leads came back",
      detail: `Zoho returned no records from the ${config.module} module for your user.`,
    });
    return checks;
  }
  if (data.truncated) {
    checks.push({
      level: "problem",
      title: "Not all leads were loaded",
      detail: `Loaded the ${count(totals.records)} most recent leads, then stopped${
        data.loadError ? ` (${data.loadError})` : " at the safety limit"
      }. Every figure is incomplete.`,
    });
  } else {
    checks.push({
      level: "ok",
      title: `Loaded ${count(totals.records)} leads`,
      detail: `Every record in the ${config.module} module that your user can see.`,
    });
  }

  const salesLayouts = diagnostics.layouts.filter((layout) => layout.kind === "sales");
  const admissionsLayouts = diagnostics.layouts.filter((layout) => layout.kind === "admissions");
  const otherLayouts = diagnostics.layouts.filter((layout) => layout.kind === "other");

  const layoutNames = (layouts: { name: string }[]) => quoted([...new Set(layouts.map((layout) => layout.name))]);
  const plural = (layouts: { name: string }[]) => (new Set(layouts.map((layout) => layout.name)).size > 1 ? "s" : "");

  if (totals.sortedByGuess > 0) {
    checks.push({
      level: "problem",
      title: "Leads came back without a layout name",
      detail: `${count(
        totals.sortedByGuess,
      )} leads have no layout name and no recognised lead source, so they can't be told apart: each is treated as a sales lead unless it is at a sale state. Figures are unreliable until this is fixed.`,
    });
  } else {
    checks.push(
      salesLayouts.length > 0
        ? {
            level: "ok",
            title: `${count(totals.salesLeads)} sales leads`,
            detail: `From the ${layoutNames(salesLayouts)} layout${plural(salesLayouts)}.`,
          }
        : {
            level: "problem",
            title: "No sales layout found",
            detail: `No layout name contains ${quoted(config.salesLayoutPatterns)} and no lead source contains ${quoted(
              config.salesSourcePatterns,
            )}. Layouts found: ${layoutNames(diagnostics.layouts)}.`,
          },
    );
    checks.push(
      admissionsLayouts.length > 0
        ? {
            level: "ok",
            title: `${count(totals.applicants)} applicants`,
            detail: `From the ${layoutNames(admissionsLayouts)} layout${plural(admissionsLayouts)}.`,
          }
        : {
            level: "problem",
            title: "No admissions layout found",
            detail: `No layout name contains ${quoted(config.admissionsLayoutPatterns)} and no lead source contains ${quoted(
              config.admissionsSourcePatterns,
            )}, so no applications or sales can be counted.`,
          },
    );
    if (otherLayouts.length > 0) {
      checks.push({
        level: "info",
        title: `${count(otherLayouts.reduce((sum, layout) => sum + layout.records, 0))} leads on other layouts are left out`,
        detail: `Layouts not treated as sales or admissions: ${layoutNames(
          otherLayouts,
        )}. Their lead source is not one the hub recognises either.`,
      });
    }
  }
  if (totals.sortedBySource > 0) {
    checks.push({
      level: "info",
      title: `${count(totals.sortedBySource)} leads were sorted by lead source`,
      detail: `Their layout name is not one the hub recognises, so a lead source containing ${quoted(
        config.salesSourcePatterns,
      )} makes a sales lead and one containing ${quoted(config.admissionsSourcePatterns)} makes an applicant.`,
    });
  }

  if (model.leads.length > 0) {
    const owners = new Map<string, { name: string; leads: number }>();
    for (const lead of model.leads) {
      const key = lead.ownerId || lead.owner;
      const owner = owners.get(key) ?? { name: lead.owner || "No owner", leads: 0 };
      owner.leads++;
      owners.set(key, owner);
    }
    const list = [...owners.values()].sort((a, b) => b.leads - a.leads);
    checks.push({
      level: "info",
      title: `Sales leads are owned by ${count(list.length)} ${list.length === 1 ? "person" : "people"}`,
      detail: `${list
        .map((owner) => `${owner.name} (${count(owner.leads)})`)
        .join(", ")}. All of them count in the sales team overview. A sales colleague's own view shows the leads they own or were selected to take the call for.`,
    });
  }

  if (teamListed && team) {
    const names = team.people.map((person) => person.name);
    const missing = team.notFound.length > 0 ? ` Not found among the lead and task owners: ${quoted(team.notFound)}.` : "";
    checks.push({
      level: team.notFound.length > 0 || names.length === 0 ? "warn" : "ok",
      title: names.length > 0 ? `Sales team: ${names.join(", ")}` : "Nobody in the sales team was found",
      detail: `The hub settings list ${quoted(
        config.team,
      )}. Only these people can be picked, are ranked and have their tasks shown.${missing}`,
    });
  }

  if (data.fields.length === 0) {
    checks.push({
      level: "problem",
      title: "The field list could not be read",
      detail: "Without it the Blueprint state field can't be found, so no applications or sales can be counted.",
    });
    return checks;
  }

  if (!diagnostics.stateField) {
    checks.push({
      level: "problem",
      title: "Blueprint state field not found",
      detail: `No picklist in the ${config.module} module contains any of ${quoted(
        config.convertedStates,
      )}. No applications or sales can be counted.`,
    });
  } else {
    checks.push({
      level: "ok",
      title: `Blueprint state field: ${fieldLabel(diagnostics.stateField)}`,
      detail: `API name ${diagnostics.stateField.api_name}.`,
    });
    if (diagnostics.statesNotInPicklist.length > 0) {
      checks.push({
        level: "warn",
        title: "Some sale states were not found",
        detail: `Not in the picklist: ${quoted(diagnostics.statesNotInPicklist)}. Applicants at these states are not being counted as sales; check the spelling against the CRM.`,
      });
    }
  }

  checks.push(
    diagnostics.sourceField
      ? {
          level: "ok",
          title: `Lead source field: ${fieldLabel(diagnostics.sourceField)}`,
          detail: `API name ${diagnostics.sourceField.api_name}.`,
        }
      : {
          level: "warn",
          title: "Lead source field not found",
          detail: `Expected a field with the API name ${diagnostics.sourceApi}. Lead sources will show as "Not set".`,
        },
  );
  for (const group of config.sourceGroups) {
    checks.push({
      level: "info",
      title: `Lead sources counted together as "${group.name}"`,
      detail: `Leads whose source is ${quoted(group.sources)} are reported under "${group.name}". Nothing is changed in Zoho.`,
    });
  }

  if (config.shownSources.length > 0) {
    const others = diagnostics.otherSources;
    checks.push({
      level: "info",
      title: `Lead sources listed: ${config.shownSources.join(", ")}; the rest are counted as "${config.otherSourcesName}"`,
      detail:
        others.length > 0
          ? `"${config.otherSourcesName}" is made up of ${others
              .map((source) => `${source.name} (${count(source.leads)})`)
              .join(", ")}. Each lead still shows its own source on the Leads tab.`
          : `No sales lead has any other source, so "${config.otherSourcesName}" is empty.`,
    });
  }

  // Saved Zoho filters that pick a lead source out of the enquiries.
  const visibleFilters =
    data.viewNames.length > 0
      ? ` Filters this sign-in can see on ${config.module}: ${quoted(data.viewNames)}.`
      : " No saved filters came back for this sign-in.";
  for (const view of diagnostics.sourceViews) {
    if (view.status === "applied") {
      checks.push({
        level: view.leads > 0 ? "ok" : "warn",
        title: `Lead source "${view.name}" comes from the Zoho filter "${view.name}": ${count(view.leads)} sales leads`,
        detail:
          `A lead that meets the filter is reported under "${view.name}" instead of its Lead Source field. The rule is read from Zoho each time the hub loads: ${view.rule}.` +
          (view.leads === 0 ? " No sales lead meets it, so check the rule in Zoho." : ""),
      });
    } else if (view.status === "unsupported") {
      checks.push({
        level: "warn",
        title: `The Zoho filter "${view.name}" can't be applied`,
        detail: `Its rule uses ${quoted(view.unsupported)}, which the hub can't work out for itself, so these leads stay under their Lead Source field rather than being miscounted. The rule: ${view.rule}.`,
      });
    } else if (view.status === "noRule") {
      checks.push({
        level: "warn",
        title: `The Zoho filter "${view.name}" came back without a rule`,
        detail: `Zoho listed the filter but not its conditions${
          data.viewsError ? ` (${data.viewsError})` : ""
        }, so these leads stay under their Lead Source field.`,
      });
    } else {
      checks.push({
        level: "warn",
        title: `The Zoho filter "${view.name}" was not found`,
        detail:
          (data.viewsError
            ? `The saved filters could not be read. Zoho returned: ${data.viewsError}.`
            : `The hub settings list it as a lead source, but no saved filter on ${config.module} has that name for this sign-in.${visibleFilters}`) +
          " Until it is found, these leads stay under their Lead Source field. The filter must be shared with everyone who uses the hub.",
      });
    }
  }

  if (diagnostics.courseField) {
    const others = diagnostics.courseCandidates.filter((field) => field !== diagnostics.courseField).map(fieldLabel);
    checks.push({
      level: others.length > 0 ? "info" : "ok",
      title: `Course field: ${fieldLabel(diagnostics.courseField)}`,
      detail:
        `API name ${diagnostics.courseField.api_name}.` +
        (others.length > 0 ? ` Chosen as the closest match; also considered ${quoted(others)}.` : ""),
    });
  } else if (!diagnostics.courseSelect.courseApi) {
    checks.push({
      level: "warn",
      title: "Course field not found",
      detail: 'No suitable field has "course" in its label, so sales by course can\'t be shown.',
    });
  }

  const courseSelect = diagnostics.courseSelect;
  if (courseSelect.courseApi) {
    const from = courseSelect.from ? ` from ${fmtDate(courseSelect.from)}` : "";
    checks.push({
      level: "ok",
      title: `Course Select on the application${from}`,
      detail:
        `API name ${courseSelect.courseApi}` +
        (courseSelect.courseField ? "" : " (not in the field list for this sign-in; still read from each record)") +
        `. ${count(courseSelect.sales)} sales took their course from it` +
        (courseSelect.salesWithoutCourse
          ? `; ${count(courseSelect.salesWithoutCourse)} sales from an application had no Course Select`
          : "") +
        ".",
    });
  }
  if (courseSelect.bridgingApi) {
    checks.push({
      level: "ok",
      title: `Bridging Maths box: ${courseSelect.bridgingApi}`,
      detail: `${count(courseSelect.bridgingSales)} sales are counted in the Bridging Maths row (the box ticked, or Bridging Maths chosen as the course).`,
    });
  }

  if (diagnostics.callTakerField) {
    checks.push({
      level: "ok",
      title: `Call taker field: ${fieldLabel(diagnostics.callTakerField)}`,
      detail: `API name ${diagnostics.callTakerField.api_name}. ${count(
        totals.salesLeadsWithCallTaker,
      )} sales leads have someone selected. A lead counts for its owner and for the person selected to take the call.`,
    });
    if (diagnostics.callTakersUnmatched.length > 0) {
      checks.push({
        level: "warn",
        title: "Some call takers could not be matched to a Zoho user",
        detail: `${quoted(
          diagnostics.callTakersUnmatched,
        )} match no lead owner by name, so these leads can't appear in that person's own view. A user field avoids this.`,
      });
    }
  } else {
    checks.push({
      level: "warn",
      title: "No field found for who takes the call",
      detail:
        'No user field on the lead has "call" in its label, so every figure is based on the lead owner only. If the field has a different name, its API name can be set in the hub settings.',
    });
  }

  const preferred = preferredContactField(data.fields, config);
  if (preferred) {
    checks.push({
      level: "ok",
      title: `Preferred call time field: ${fieldLabel(preferred)}`,
      detail: `API name ${preferred.api_name}. The Calendar tab shows each value as a ${config.calendar.slotMinutes}-minute call slot.`,
    });
  } else {
    checks.push({
      level: "warn",
      title: "Preferred Contact Date & Time field not found",
      detail:
        'No datetime field labelled like "Preferred Contact Date & Time". The Calendar tab will have nothing to show until this field is found or its API name is set in the hub settings.',
    });
  }

  if (data.availabilityError && data.availability.length === 0) {
    checks.push({
      level: "warn",
      title: "Call availability could not be loaded",
      detail: `Expected Zoho module "${config.availability.module}". Zoho returned: ${data.availabilityError}. Create that custom module (Owner, Weekday, Start_Time, End_Time) or the Calendar cannot enforce working hours.`,
    });
  } else if (data.availability.length === 0) {
    checks.push({
      level: "info",
      title: "No call availability windows yet",
      detail: `Module "${config.availability.module}" loaded with no rows. Each salesperson should set Mon–Fri windows on the Calendar tab (Sarah can edit everyone's).`,
    });
  } else {
    checks.push({
      level: "ok",
      title: `Loaded ${count(data.availability.length)} call availability windows`,
      detail: `From the ${config.availability.module} module. Used to block booking outside working hours.`,
    });
  }

  if (totals.historicStudents > 0) {
    checks.push({
      level: "ok",
      title: `Historic students: ${count(totals.historicStudents)}`,
      detail: `${count(totals.historicConversions)} matched an open sales lead by email, phone or name and counted as a sale. ${count(
        totals.historicUnmatched,
      )} did not match. When the same person is also in the Admissions Blueprint, the Blueprint wins.`,
    });
  } else {
    checks.push({
      level: "info",
      title: "No historic student list loaded",
      detail:
        "Sales come from the Admissions Blueprint only. To include the Students spreadsheet, run npm run prepare:historic on this computer before publishing.",
    });
  }

  checks.push({
    level: "info",
    title: "Applications and sales are counted against the leads they came from",
    detail:
      "For any period the hub counts the leads received in it, how many of those leads became an application and how many of those a sale, whenever that happened. A sale is still counted as an application. It does not date them: Zoho does not let this page read when an applicant's status changed, and the date a record was last edited is not reliable.",
  });

  const funnelFrom = funnelStart(config);
  const since = funnelFrom
    ? funnelFrom.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
    : "";
  checks.push({
    level: "info",
    title: `${count(totals.applications)} applications in total, ${count(totals.conversions)} of them sales`,
    detail:
      `An applicant at any state on the Admissions Blueprint is an application${
        funnelFrom ? `, for leads received from ${since}` : ""
      }. ${count(totals.unmatchedApplications)} applicants not yet at a sale state had no matching sales enquiry, so each is counted as one lead and one application.` +
      (config.applicationSourceName
        ? ` An applicant whose record has no Lead Source is reported under "${config.applicationSourceName}".`
        : "") +
      (funnelFrom
        ? ` Leads received before ${since} are counted as a sale or not, as they always were, because there is no record of the application step for them; ${count(
            totals.applicationsBeforeFunnel,
          )} applicants not yet at a sale state belong to such leads and are not shown as applications. A period starting before ${since} is shown as leads, conversions and rate.`
        : "") +
      (totals.applicantsWithoutState > 0
        ? ` ${count(totals.applicantsWithoutState)} records on the admissions layout have no Blueprint state and are not counted as applications.`
        : ""),
  });

  checks.push({
    level: "info",
    title: `${count(totals.conversions)} sales in total`,
    detail:
      `${count(totals.convertedApplicants)} applicants are at a sale state` +
      (totals.historicConversions > 0 ? `, and ${count(totals.historicConversions)} came from the historic student list` : "") +
      `. ${count(totals.unmatchedApplicants)} of them had no matching sales enquiry, so each is counted as one lead, one application and one sale.` +
      (totals.salesLeadsWithoutEmail > 0
        ? ` ${count(totals.salesLeadsWithoutEmail)} sales leads have no email and can never be matched by email.`
        : ""),
  });

  return checks;
}
