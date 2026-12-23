import {
  callout,
  columns,
  field,
  heading,
  list,
  namedRows,
  pageBreak,
  paragraph,
  rich,
  table,
} from "./blocks";
import type { PremadeTemplateSource } from "./types";

/**
 * Premade TABLE templates. Each one is built around a captioned table with
 * column headings, which is what the accessibility checker looks for. See
 * document-templates.ts for how to add your own.
 */
export const tableTemplates: PremadeTemplateSource[] = [
  {
    slug: "weekly-schedule",
    description: "A week at a glance: one row per day, with time and activity columns.",
    template: {
      id: "",
      title: "Weekly schedule for {{person_or_team}}",
      language: "en",
      blocks: [
        {
          id: "ws-intro",
          type: "paragraph",
          textContent: "Schedule for the week of {{week_start}}.",
        },
        {
          id: "ws-table",
          type: "table",
          tableData: {
            caption: "Weekly schedule by day",
            headers: ["Day", "Time", "Activity", "Location"],
            rows: [
              ["Monday", "", "", ""],
              ["Tuesday", "", "", ""],
              ["Wednesday", "", "", ""],
              ["Thursday", "", "", ""],
              ["Friday", "", "", ""],
            ],
          },
        },
      ],
    },
  },
  {
    slug: "budget-summary",
    description: "Compare planned and actual spending by category.",
    template: {
      id: "",
      title: "Budget summary: {{budget_period}}",
      language: "en",
      blocks: [
        {
          id: "bs-intro",
          type: "paragraph",
          textContent: "Prepared by {{prepared_by}} for {{department}}.",
        },
        {
          id: "bs-table",
          type: "table",
          tableData: {
            caption: "Planned and actual spending by category",
            headers: ["Category", "Planned", "Actual", "Difference"],
            rows: [
              ["{{category_1}}", "", "", ""],
              ["{{category_2}}", "", "", ""],
              ["{{category_3}}", "", "", ""],
              ["Total", "", "", ""],
            ],
          },
        },
        {
          id: "bs-notes",
          type: "paragraph",
          textContent: "Notes: {{budget_notes}}",
        },
      ],
    },
  },
  {
    slug: "task-tracker",
    description: "Track tasks, owners and due dates, with a column to mark each one done.",
    template: {
      id: "",
      title: "Task tracker: {{project_name}}",
      language: "en",
      blocks: [
        {
          id: "tt-intro",
          type: "paragraph",
          textContent: "Tasks for {{project_name}}, managed by {{project_lead}}.",
        },
        {
          id: "tt-table",
          type: "table",
          tableData: {
            caption: "Project tasks with owner, due date and completion",
            headers: ["Task", "Owner", "Due date", "Done"],
            rows: namedRows("task", 4, 4),
          },
        },
      ],
    },
  },
  {
    slug: "invoice",
    description: "Bill a customer: both parties’ details, line items with a total, and how to pay.",
    template: {
      id: "",
      title: "Invoice {{invoice_number}}",
      language: "en",
      themeStyle: "invoice",
      themeColor: "blue",
      blocks: [
        columns("iv-parties", [
          rich("<p><strong>From</strong></p><p>{{business_name}}<br>{{business_address}}<br>{{business_email}}</p>"),
          rich("<p><strong>Bill to</strong></p><p>{{customer_name}}<br>{{customer_address}}<br>{{customer_email}}</p>"),
        ]),
        paragraph(
          "iv-dates",
          rich("<p><strong>Invoice date:</strong> {{invoice_date}}<br><strong>Payment due:</strong> {{due_date}}</p>"),
        ),
        heading("iv-h-items", "h2", "Items"),
        table("iv-items", {
          caption: "Items billed, with quantity, unit price and amount",
          headings: "both",
          headers: ["Item", "Quantity", "Unit price", "Amount"],
          rows: [
            ["{{item_1}}", "{{item_1_quantity}}", "{{item_1_price}}", "{{item_1_amount}}"],
            ["{{item_2}}", "{{item_2_quantity}}", "{{item_2_price}}", "{{item_2_amount}}"],
            ["{{item_3}}", "{{item_3_quantity}}", "{{item_3_price}}", "{{item_3_amount}}"],
            ["Total due", "", "", "{{total_due}}"],
          ],
        }),
        callout(
          "iv-pay",
          "How to pay",
          "{{payment_instructions}} Include invoice number {{invoice_number}} with your payment.",
        ),
        paragraph("iv-thanks", "Thank you for your business. Send questions about this invoice to {{business_email}}."),
      ],
    },
  },
  {
    slug: "quarterly-results",
    description: "Report targets and actual results for four quarters, with each quarter’s columns grouped together.",
    template: {
      id: "",
      title: "Quarterly results {{year}}: {{team_name}}",
      language: "en",
      pageOrientation: "landscape",
      themeStyle: "report",
      themeColor: "green",
      pageNumbersEnabled: true,
      blocks: [
        heading("qr-h-results", "h2", "Results by measure"),
        table("qr-table", {
          caption: "Target and actual results for each quarter of {{year}}",
          headings: "both",
          headerGroups: [
            [
              { text: "", span: 1 },
              { text: "Quarter 1", span: 2 },
              { text: "Quarter 2", span: 2 },
              { text: "Quarter 3", span: 2 },
              { text: "Quarter 4", span: 2 },
            ],
          ],
          headers: ["Measure", "Target", "Actual", "Target", "Actual", "Target", "Actual", "Target", "Actual"],
          rows: ["{{measure_1}}", "{{measure_2}}", "{{measure_3}}", "{{measure_4}}"].map((measure) => [
            measure,
            ...Array<string>(8).fill(""),
          ]),
        }),
        callout("qr-takeaway", "Key takeaway", "{{key_takeaway}}"),
        pageBreak("qr-break"),
        heading("qr-h-changes", "h2", "What affected the results"),
        list("qr-changes", "bulleted", ["{{reason_1}}", "{{reason_2}}", "{{reason_3}}"]),
        paragraph("qr-source", "Source: {{data_source}}. Prepared by {{prepared_by}}."),
      ],
    },
  },
  {
    slug: "comparison-chart",
    description: "Compare three options on cost, benefits, drawbacks and accessibility, then recommend one.",
    template: {
      id: "",
      title: "Comparing options for {{decision}}",
      language: "en",
      themeStyle: "modern",
      themeColor: "teal",
      blocks: [
        paragraph("cc-intro", "This comparison helps {{decision_makers}} choose between three options for {{decision}}."),
        heading("cc-h-options", "h2", "Options side by side"),
        table("cc-table", {
          caption: "Three options compared by cost, benefits, drawbacks and accessibility",
          headings: "both",
          headers: ["What we compared", "{{option_1}}", "{{option_2}}", "{{option_3}}"],
          rows: [
            ["Cost", "{{option_1_cost}}", "{{option_2_cost}}", "{{option_3_cost}}"],
            ["Benefits", "{{option_1_benefits}}", "{{option_2_benefits}}", "{{option_3_benefits}}"],
            ["Drawbacks", "{{option_1_drawbacks}}", "{{option_2_drawbacks}}", "{{option_3_drawbacks}}"],
            ["Accessibility", "{{option_1_accessibility}}", "{{option_2_accessibility}}", "{{option_3_accessibility}}"],
          ],
        }),
        callout(
          "cc-recommendation",
          "Our recommendation",
          "We recommend {{recommended_option}} because {{recommendation_reason}}.",
        ),
        heading("cc-h-next", "h2", "Next steps"),
        list("cc-next", "numbered", ["{{next_step_1}}", "{{next_step_2}}"]),
      ],
    },
  },
  {
    slug: "attendance-sheet",
    description: "Record who attended each day of the week, with room for names and notes.",
    template: {
      id: "",
      title: "Attendance sheet: {{group_name}}",
      language: "en",
      themeStyle: "classic",
      themeColor: "black",
      blocks: [
        columns("as-details", [
          rich("<p><strong>Week of:</strong> {{week_start}}</p>"),
          rich("<p><strong>Leader:</strong> {{leader_name}}</p>"),
          rich("<p><strong>Location:</strong> {{location}}</p>"),
        ]),
        paragraph("as-how", "Write “Yes” for every day each person attended."),
        table("as-table", {
          caption: "Attendance by person, Monday to Friday",
          headers: ["Name", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Notes"],
          rows: namedRows("person", 12, 7),
        }),
        field("as-signature", "signature", "Leader’s signature", {
          help: "Confirms that this record is correct",
        }),
      ],
    },
  },
  {
    slug: "risk-register",
    description: "List project risks with likelihood, impact, owner and response, plus a plain-language rating guide.",
    template: {
      id: "",
      title: "Risk register: {{project_name}}",
      language: "en",
      pageOrientation: "landscape",
      themeStyle: "soft",
      themeColor: "orange",
      pageNumbersEnabled: true,
      blocks: [
        paragraph("rr-intro", "Last reviewed on {{review_date}} by {{reviewed_by}}."),
        heading("rr-h-guide", "h2", "How risks are rated"),
        table("rr-guide", {
          caption: "What low, medium and high mean for likelihood and impact",
          headings: "both",
          headers: ["Rating", "Likelihood", "Impact"],
          rows: [
            ["Low", "Unlikely to happen", "Small delay or cost, easy to absorb"],
            ["Medium", "Could happen", "Noticeable delay or cost, needs a plan"],
            ["High", "Likely to happen", "Threatens the project’s goals"],
          ],
        }),
        pageBreak("rr-break"),
        heading("rr-h-risks", "h2", "Current risks"),
        table("rr-table", {
          caption: "Project risks with likelihood, impact, owner and response",
          headers: ["Risk", "Likelihood", "Impact", "Owner", "Response", "Closed"],
          rows: namedRows("risk", 6, 6),
        }),
        callout(
          "rr-escalate",
          "When to raise a risk",
          "Tell {{risk_contact}} right away about any risk rated high for both likelihood and impact.",
        ),
      ],
    },
  },
];
