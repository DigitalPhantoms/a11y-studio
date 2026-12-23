import {
  blankRows,
  callout,
  columns,
  divider,
  everyRow,
  field,
  heading,
  list,
  pageBreak,
  paragraph,
  rich,
  table,
} from "./blocks";
import type { PremadeTemplateSource } from "./types";

/**
 * Premade FORM templates. Every form-field label must be unique within a
 * template (the accessibility checker enforces this). See document-templates.ts
 * for how to add your own.
 */
export const formTemplates: PremadeTemplateSource[] = [
  {
    slug: "contact-information-form",
    description: "Collect a person's name, contact details and preferred way to be reached.",
    template: {
      id: "",
      title: "Contact information form",
      language: "en",
      blocks: [
        {
          id: "cf-intro",
          type: "paragraph",
          textContent: "Fields marked required must be completed before submitting.",
        },
        {
          id: "cf-name",
          type: "form-field",
          fieldData: { fieldType: "text", label: "Full name", helperText: "First and last name", required: true },
        },
        {
          id: "cf-email",
          type: "form-field",
          fieldData: { fieldType: "text", label: "Email address", helperText: "We will use this to reply", required: true },
        },
        {
          id: "cf-phone",
          type: "form-field",
          fieldData: { fieldType: "text", label: "Phone number", helperText: "Optional", required: false },
        },
        {
          id: "cf-method",
          type: "form-field",
          fieldData: {
            fieldType: "select",
            label: "Preferred contact method",
            helperText: "Choose one",
            required: true,
            options: ["Email", "Phone call", "Text message"],
          },
        },
        {
          id: "cf-message",
          type: "form-field",
          fieldData: { fieldType: "textarea", label: "Message", helperText: "How can we help?", required: false },
        },
      ],
    },
  },
  {
    slug: "event-registration-form",
    description: "Sign people up for an event, including access needs and consent.",
    template: {
      id: "",
      title: "Registration form: {{event_name}}",
      language: "en",
      blocks: [
        {
          id: "er-intro",
          type: "paragraph",
          textContent: "Register for {{event_name}} on {{event_date}} at {{event_location}}.",
        },
        { id: "er-h-you", type: "heading", headingLevel: "h2", textContent: "About you" },
        {
          id: "er-name",
          type: "form-field",
          fieldData: { fieldType: "text", label: "Attendee name", helperText: "", required: true },
        },
        {
          id: "er-email",
          type: "form-field",
          fieldData: { fieldType: "text", label: "Attendee email", helperText: "", required: true },
        },
        {
          id: "er-ticket",
          type: "form-field",
          fieldData: {
            fieldType: "select",
            label: "Ticket type",
            helperText: "",
            required: true,
            options: ["General admission", "Student", "Volunteer"],
          },
        },
        { id: "er-h-needs", type: "heading", headingLevel: "h2", textContent: "Access and consent" },
        {
          id: "er-access",
          type: "form-field",
          fieldData: {
            fieldType: "textarea",
            label: "Accessibility needs",
            helperText: "Tell us about anything that would help you take part",
            required: false,
          },
        },
        {
          id: "er-consent",
          type: "form-field",
          fieldData: {
            fieldType: "checkbox",
            label: "I agree to the event code of conduct",
            helperText: "",
            required: true,
          },
        },
        {
          id: "er-signature",
          type: "form-field",
          fieldData: { fieldType: "signature", label: "Signature", helperText: "", required: true },
        },
      ],
    },
  },
  {
    slug: "feedback-survey",
    description: "A short survey with a rating, a few comments and an optional follow-up.",
    template: {
      id: "",
      title: "Feedback survey: {{service_name}}",
      language: "en",
      blocks: [
        {
          id: "fs-intro",
          type: "paragraph",
          textContent: "Thank you for using {{service_name}}. Your answers help us improve.",
        },
        {
          id: "fs-rating",
          type: "form-field",
          fieldData: {
            fieldType: "select",
            label: "Overall rating",
            helperText: "1 is poor, 5 is excellent",
            required: true,
            options: ["1", "2", "3", "4", "5"],
          },
        },
        {
          id: "fs-liked",
          type: "form-field",
          fieldData: { fieldType: "textarea", label: "What worked well", helperText: "", required: false },
        },
        {
          id: "fs-improve",
          type: "form-field",
          fieldData: { fieldType: "textarea", label: "What could be better", helperText: "", required: false },
        },
        {
          id: "fs-followup",
          type: "form-field",
          fieldData: {
            fieldType: "checkbox",
            label: "You may contact me about my feedback",
            helperText: "",
            required: false,
          },
        },
      ],
    },
  },
  {
    slug: "job-application-form",
    description: "Collect an applicant’s details, work history, availability and signature.",
    template: {
      id: "",
      title: "Job application: {{job_title}}",
      language: "en",
      themeStyle: "modern",
      themeColor: "blue",
      pageNumbersEnabled: true,
      blocks: [
        paragraph(
          "ja-intro",
          "Apply to join {{organization_name}} as {{job_title}}. Return this form to {{return_email}} by {{closing_date}}.",
        ),
        callout(
          "ja-access",
          "Need an adjustment?",
          "If you need this form in another format, or support at any stage, contact {{hiring_contact}}. Asking will not affect your application.",
        ),
        heading("ja-h-you", "h2", "Your details"),
        field("ja-name", "text", "Full name", { required: true }),
        field("ja-email", "text", "Email address", { help: "For example, name@example.com", required: true }),
        field("ja-phone", "text", "Phone number"),
        heading("ja-h-work", "h2", "Work history"),
        paragraph("ja-work-intro", "Start with your most recent job. Include volunteer work if it is relevant."),
        table("ja-work", {
          caption: "Work history with employer, role and dates",
          headers: ["Employer", "Role", "Start date", "End date"],
          rows: blankRows(3, 4),
          fillable: everyRow(3, ["text", "text", "text", "text"]),
        }),
        heading("ja-h-fit", "h2", "About this role"),
        field("ja-why", "textarea", "Why you are interested in this role", { required: true }),
        field("ja-skills", "textarea", "Skills and experience you would bring", { required: true }),
        field("ja-hours", "select", "Preferred working pattern", {
          help: "Choose one",
          options: ["Full time", "Part time", "Either"],
        }),
        field("ja-start", "text", "Earliest start date", { help: "Month, day and year" }),
        divider("ja-divider"),
        heading("ja-h-declaration", "h2", "Declaration"),
        field("ja-confirm", "checkbox", "The information I have given is true and complete", { required: true }),
        field("ja-signature", "signature", "Applicant signature", { required: true }),
        field("ja-date", "text", "Date signed", { help: "Month, day and year", required: true }),
      ],
    },
  },
  {
    slug: "expense-claim-form",
    description: "Claim back costs: instructions, an itemized expense table, and employee and approver signatures.",
    template: {
      id: "",
      title: "Expense claim form",
      language: "en",
      themeStyle: "invoice",
      themeColor: "green",
      blocks: [
        heading("ec-h-how", "h2", "How to claim"),
        list("ec-how", "numbered", [
          "List each expense on its own row.",
          "Attach a receipt for every item.",
          "Send the signed form to {{finance_email}} within {{claim_deadline}} of the expense.",
        ]),
        heading("ec-h-you", "h2", "Employee details"),
        field("ec-name", "text", "Employee name", { required: true }),
        field("ec-department", "text", "Department", { required: true }),
        field("ec-purpose", "text", "Reason for the expenses", {
          help: "For example, a conference or client visit",
          required: true,
        }),
        heading("ec-h-items", "h2", "Expenses"),
        table("ec-items", {
          caption: "Expenses with date, description, category, amount and receipt",
          headers: ["Date", "Description", "Category", "Amount", "Receipt attached"],
          rows: blankRows(6, 5),
          fillable: everyRow(6, ["text", "text", "text", "text", "checkbox"]),
        }),
        field("ec-total", "text", "Total claimed", { help: "Add up the Amount column", required: true }),
        field("ec-method", "select", "How you would like to be paid", {
          help: "Choose one",
          required: true,
          options: ["Direct deposit", "Check", "With my next paycheck"],
        }),
        heading("ec-h-sign", "h2", "Sign-off"),
        field("ec-confirm", "checkbox", "These expenses were for work and have not been claimed before", {
          required: true,
        }),
        field("ec-employee-signature", "signature", "Employee signature", { required: true }),
        field("ec-approver-name", "text", "Approver name"),
        field("ec-approver-signature", "signature", "Approver signature"),
      ],
    },
  },
  {
    slug: "leave-request-form",
    description: "Ask for time off, plan cover for the work, and record the manager’s decision.",
    template: {
      id: "",
      title: "Leave request form",
      language: "en",
      themeStyle: "minimal",
      themeColor: "teal",
      blocks: [
        paragraph("lr-intro", "Send this form to {{manager_or_team}} at least {{notice_period}} before your leave starts."),
        callout(
          "lr-urgent",
          "Urgent or unplanned leave",
          "You do not need to fill in this form first. Call {{urgent_contact}} and complete it when you can.",
        ),
        heading("lr-h-request", "h2", "Your request"),
        field("lr-name", "text", "Employee name", { required: true }),
        field("lr-type", "select", "Type of leave", {
          help: "Choose one",
          required: true,
          options: ["Vacation", "Sick leave", "Family or caregiver leave", "Bereavement", "Unpaid leave", "Other"],
        }),
        field("lr-first", "text", "First day of leave", { help: "Month, day and year", required: true }),
        field("lr-return", "text", "Date you will return", { help: "Month, day and year", required: true }),
        field("lr-notes", "textarea", "Anything else we should know", {
          help: "You do not need to share medical details",
        }),
        pageBreak("lr-break"),
        heading("lr-h-cover", "h2", "Cover while you are away"),
        table("lr-cover", {
          caption: "Tasks to cover, who will do them and whether they have agreed",
          headers: ["Task", "Covered by", "Agreed"],
          rows: blankRows(3, 3),
          fillable: everyRow(3, ["text", "text", "checkbox"]),
        }),
        field("lr-signature", "signature", "Employee signature", { required: true }),
        divider("lr-divider"),
        heading("lr-h-decision", "h2", "Manager’s decision"),
        field("lr-decision", "select", "Decision", {
          help: "For the manager to complete",
          options: ["Approved", "Approved with changes", "Not approved"],
        }),
        field("lr-reason", "textarea", "Reason or changes"),
        field("lr-manager-signature", "signature", "Manager signature"),
      ],
    },
  },
  {
    slug: "incident-report-form",
    description: "Record an accident, injury or near miss: what happened, who was involved and what was done.",
    template: {
      id: "",
      title: "Incident report form",
      language: "en",
      themeStyle: "bold",
      themeColor: "red",
      pageNumbersEnabled: true,
      blocks: [
        callout(
          "ir-emergency",
          "In an emergency",
          "Call {{emergency_number}} first. Fill in this form when everyone is safe.",
        ),
        paragraph(
          "ir-intro",
          "Complete this form within {{report_deadline}} of the incident and send it to {{safety_contact}}. Record facts, not opinions.",
        ),
        heading("ir-h-incident", "h2", "About the incident"),
        field("ir-date", "text", "Date and time of the incident", { help: "Include AM or PM", required: true }),
        field("ir-place", "text", "Location", { help: "Building, room or area", required: true }),
        field("ir-type", "select", "Type of incident", {
          help: "Choose the closest match",
          required: true,
          options: ["Injury", "Illness", "Near miss", "Property damage", "Security concern", "Other"],
        }),
        field("ir-what", "textarea", "What happened", {
          help: "Describe events in the order they happened",
          required: true,
        }),
        pageBreak("ir-break-people"),
        heading("ir-h-people", "h2", "People involved"),
        table("ir-people", {
          caption: "People involved, with their role, contact details and whether they were injured",
          headers: ["Name", "Role or witness", "Phone or email", "Injured"],
          rows: blankRows(4, 4),
          fillable: everyRow(4, ["text", "text", "text", "checkbox"]),
        }),
        heading("ir-h-response", "h2", "Response"),
        field("ir-first-aid", "checkbox", "First aid was given"),
        field("ir-services", "checkbox", "Emergency services were called"),
        field("ir-action", "textarea", "Action taken right away", { required: true }),
        field("ir-prevent", "textarea", "How this could be prevented"),
        pageBreak("ir-break-reporter"),
        heading("ir-h-reporter", "h2", "Person making this report"),
        field("ir-name", "text", "Reporter name", { required: true }),
        field("ir-signature", "signature", "Reporter signature", { required: true }),
        field("ir-signed", "text", "Date of report", { help: "Month, day and year", required: true }),
      ],
    },
  },
  {
    slug: "accommodation-request-form",
    description: "Let people ask for a disability accommodation, with a privacy note and clear next steps.",
    template: {
      id: "",
      title: "Accommodation request form",
      language: "en",
      themeStyle: "soft",
      themeColor: "purple",
      pageNumbersEnabled: true,
      blocks: [
        paragraph(
          "ar-intro",
          "Use this form to ask {{organization_name}} for a change that would help you work, learn or take part.",
        ),
        columns("ar-contact", [
          rich(
            "<p><strong>Questions or help with this form</strong></p><p>{{coordinator_name}}<br>{{coordinator_email}}<br>{{coordinator_phone}}</p>",
          ),
          rich(
            "<p><strong>Other ways to ask</strong></p><p>You can also make this request by phone, by email or in person.</p>",
          ),
        ]),
        callout(
          "ar-privacy",
          "Your privacy",
          "Only people who need to know will see this form. You do not have to name a diagnosis.",
        ),
        heading("ar-h-you", "h2", "About you"),
        field("ar-name", "text", "Your name", { required: true }),
        field("ar-reach", "text", "Best way to reach you", {
          help: "An email address or phone number",
          required: true,
        }),
        heading("ar-h-request", "h2", "Your request"),
        field("ar-barrier", "textarea", "What is difficult right now", {
          help: "Describe the task, place or activity",
          required: true,
        }),
        field("ar-change", "textarea", "What would help", {
          help: "If you are not sure, leave this blank and we will look at options with you",
        }),
        field("ar-when", "select", "When you need it", {
          help: "Choose one",
          required: true,
          options: ["As soon as possible", "Within two weeks", "Within a month", "By a specific date"],
        }),
        field("ar-date", "text", "Specific date, if there is one", { help: "Month, day and year" }),
        field("ar-signature", "signature", "Your signature"),
        divider("ar-divider"),
        heading("ar-h-next", "h2", "What happens next"),
        list("ar-next", "numbered", [
          "We will confirm that we received your request within {{reply_time}}.",
          "We will talk with you about what would work best.",
          "We will send you the decision in writing.",
        ]),
      ],
    },
  },
];
