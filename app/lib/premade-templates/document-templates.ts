import {
  callout,
  columns,
  contents,
  divider,
  heading,
  list,
  paragraph,
  rich,
  table,
} from "./blocks";
import type { PremadeTemplateSource } from "./types";

/**
 * Premade DOCUMENT templates.
 *
 * To add one, build it in the Template Builder, download its JSON, and paste the
 * `template` object into a new entry below. The `id` inside the pasted JSON is
 * ignored: the entry's `slug` becomes the permanent id (`premade-<slug>`), so
 * keep each slug unique and never change it once people have used the template.
 */
export const documentTemplates: PremadeTemplateSource[] = [
  {
    slug: "board-advisory",
    description:
      "Agenda and notes for a board advisory meeting: call to order, roll call, agenda approval, regular and other business, adjournment.",
    template: {
      "id": "",
      "title": "Board Advisory {{topic}}",
      "language": "en",
      "logoEnabled": false,
      "blocks": [
        {
          "id": "15aa2ef6-fe04-408b-a4ca-34771edb2c4f",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p>I. Call to Order: {{time}}</p>"
        },
        {
          "id": "4a213649-d223-4125-943c-6b1ceecd67e4",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>A. Roll Call</p>"
        },
        {
          "id": "236cb6ca-8e3b-4adf-911d-b7207d2c7e53",
          "type": "paragraph",
          "textContent": "a11y-rich-text:<p><strong>Members Present:</strong> {{present_members}}</p>"
        },
        {
          "id": "b2f6b427-c64d-4775-8ec9-c523739676da",
          "type": "paragraph",
          "textContent": "a11y-rich-text:<p><strong>Members Absent:</strong> {{absent_members}}</p>"
        },
        {
          "id": "1de7b7f6-1749-46dd-b408-64fd996d6c63",
          "type": "paragraph",
          "textContent": "a11y-rich-text:<p><strong>Staff Present:</strong> {{present_staff}}</p>"
        },
        {
          "id": "cf065c5d-112f-45c4-99a3-442b679007f2",
          "type": "paragraph",
          "textContent": "a11y-rich-text:<p><strong>Staff Absent:</strong> {{absent_staff}}</p>"
        },
        {
          "id": "03afd42c-6757-4817-8779-327a5e8673cd",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>B. Member and Staff Introductions</p>"
        },
        {
          "id": "db7eb8f8-e6b0-4c7a-9ea2-7cf79971d343",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "ea694edd-e879-4d88-b04f-22313727c055",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>C. Chairperson Comments</p>"
        },
        {
          "id": "b3e076d0-12eb-466d-ba0e-97a7b8f569f1",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "52ce2348-5acf-4bf4-b9aa-917fa51063ca",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>D. Public Comment</p>"
        },
        {
          "id": "b1f5c623-6dc7-4ae8-915d-28a4ebfa528c",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "58efef8d-a610-4a08-b654-7f73c6ba6b10",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>Quorum</p>"
        },
        {
          "id": "5cbb443f-e3ab-4cac-85d8-da47d1e571fd",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "cd2cca7f-91bf-46b0-9793-c8e597120c0d",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p>II. Agenda Approval</p>"
        },
        {
          "id": "29a88cc0-5566-4052-ba67-fc9f7f0faabe",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>A. Additions, Deletions, Substitutions</p>"
        },
        {
          "id": "470d3c39-e140-44b8-ac94-aaa3fe5e5876",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "bbce337a-ec23-4814-b2b1-4ac902a22c98",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>B. Adoption Motion</p>"
        },
        {
          "id": "7c45f4ba-0f83-4b16-a14e-67d127be51ef",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>C. Approval of Minutes</p>"
        },
        {
          "id": "5f0a3154-1012-43e9-8b77-83b28a365a9a",
          "type": "paragraph",
          "textContent": "a11y-rich-text:<p></p>"
        },
        {
          "id": "e3161972-b704-4eac-af7d-1e155cfd91ee",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p>III. Regular Business</p>"
        },
        {
          "id": "06081a85-630c-4e1d-bfb2-a7586d244edd",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>A. </p>"
        },
        {
          "id": "19410057-3a11-4d6f-97ec-be0475818ffb",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "5a4dcd8e-bbb8-4668-87f6-f431f4ad7d7a",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>B. </p>"
        },
        {
          "id": "f01948bf-5358-4719-ae21-acd693dd0a4a",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "6cb4c319-cab4-4a7f-b69c-ac7cee187a43",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>D. </p>"
        },
        {
          "id": "4daf9239-eed9-4e18-b311-6c034b10223b",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "8e4b70e1-08e4-458a-b2bb-faf9a7d9da06",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>C. </p><p></p>"
        },
        {
          "id": "7c841b99-8e15-411c-8137-3a7f5b584803",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "16b58e1c-ddeb-490f-b81d-39f588c4a71d",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>IV. Other Business</p>"
        },
        {
          "id": "20953d64-4c6f-42a4-a24d-bc9bf2622f31",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p>A. Staff Updates</p>"
        },
        {
          "id": "b6f1b24a-f76e-4598-8113-c7a3b540f8a3",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "4afd7bd0-2e2f-4b8e-83e5-5aae55fa90ff",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>B. Member Updates</p>"
        },
        {
          "id": "a19b06fd-6c97-46fc-a465-29ebf9532593",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "af379b3f-11c9-418d-8eaa-e5bbb879d8bb",
          "type": "heading",
          "headingLevel": "h3",
          "textContent": "a11y-rich-text:<p>C. Chair's Comments</p>"
        },
        {
          "id": "b193d908-3911-4415-9e63-8f1fd41344ea",
          "type": "paragraph",
          "textContent": ""
        },
        {
          "id": "ffa4967c-c2ee-4977-8c18-619943016159",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p>V. Adjournment</p>"
        },
        {
          "id": "3dab9d45-3877-4f87-94a6-d6965f1b7615",
          "type": "paragraph",
          "textContent": ""
        }
      ],
      "headerEnabled": false,
      "headerAlignment": "left",
      "footerEnabled": false,
      "footerAlignment": "left",
      "pageNumbersEnabled": true,
      "pageNumberAlignment": "right",
      "titleAlignment": "center"
    },
  },
  {
    slug: "contract-review-committee-minutes",
    description:
      "Minutes for a contract review committee, with attendance tables for voting members and department guests.",
    template: {
      "id": "",
      "title": "Contract Review Committee Minutes {{date}}",
      "language": "en",
      "logoEnabled": false,
      "blocks": [
        {
          "id": "f4ed4c25-af91-4136-8df7-b1767ea952bb",
          "type": "table",
          "tableData": {
            "caption": "a11y-rich-text:<p>Voting Members</p>",
            "headers": [
              "a11y-rich-text:<p>Member</p>",
              "a11y-rich-text:<p>Attendance</p>"
            ],
            "rows": [
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ]
            ]
          }
        },
        {
          "id": "5a147d86-9fa4-4022-a2ec-9c8012482f2a",
          "type": "table",
          "tableData": {
            "caption": "a11y-rich-text:<p>Department Representatives (Guests) Present:</p>",
            "headers": [
              "a11y-rich-text:<p>Representative</p>",
              "a11y-rich-text:<p>Attendance</p>"
            ],
            "rows": [
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ],
              [
                "",
                ""
              ]
            ]
          }
        },
        {
          "id": "adf3a0a0-043f-4853-a9f4-dfd5e0893f7e",
          "type": "paragraph",
          "textContent": "a11y-rich-text:<p></p>"
        },
        {
          "id": "e61c7692-4fe2-4641-90dd-8c57f40cfa29",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p><strong>A.</strong></p>"
        },
        {
          "id": "03712484-6dc3-4a10-94d4-514bf7358eec",
          "type": "list",
          "listData": {
            "style": "numbered",
            "items": [
              ""
            ]
          }
        },
        {
          "id": "20607110-af2b-4721-81f1-e1a00f5ef83d",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p><strong>B. </strong></p>"
        },
        {
          "id": "e7913f53-1ec7-4896-bf6c-09c8d85fc4f4",
          "type": "list",
          "listData": {
            "style": "numbered",
            "items": [
              ""
            ]
          }
        },
        {
          "id": "0317c9ea-a70e-4fa2-9f43-fcaf24095f5a",
          "type": "heading",
          "headingLevel": "h2",
          "textContent": "a11y-rich-text:<p><strong>C. </strong></p>"
        },
        {
          "id": "460e3429-443a-4a76-85a4-3860fbb7fcd9",
          "type": "list",
          "listData": {
            "style": "bulleted",
            "items": [
              ""
            ]
          }
        }
      ],
      "headerEnabled": false,
      "headerAlignment": "left",
      "footerEnabled": false,
      "footerAlignment": "left",
      "pageNumbersEnabled": false,
      "pageNumberAlignment": "right",
      "titleAlignment": "center"
    },
  },
  {
    slug: "project-proposal",
    description:
      "Make the case for a project: summary, goals, scope, timeline, budget and next steps, with a table of contents.",
    template: {
      id: "",
      title: "Project proposal: {{project_name}}",
      language: "en",
      themeStyle: "modern",
      themeColor: "blue",
      pageNumbersEnabled: true,
      blocks: [
        paragraph("pp-intro", "Prepared for {{client_name}} by {{prepared_by}} on {{proposal_date}}."),
        callout("pp-summary", "Summary", "{{project_summary}}"),
        contents("pp-toc"),
        heading("pp-h-need", "h2", "The need"),
        paragraph("pp-need", "{{problem_to_solve}}"),
        heading("pp-h-goals", "h2", "Goals"),
        paragraph("pp-goals-intro", "When this project is finished, we will have:"),
        list("pp-goals", "bulleted", ["{{goal_1}}", "{{goal_2}}", "{{goal_3}}"]),
        heading("pp-h-scope", "h2", "Scope"),
        columns("pp-scope", [
          rich("<p><strong>Included</strong></p><p>{{work_included}}</p>"),
          rich("<p><strong>Not included</strong></p><p>{{work_not_included}}</p>"),
        ]),
        heading("pp-h-timeline", "h2", "Timeline"),
        table("pp-timeline", {
          caption: "Project phases and completion dates",
          headings: "both",
          headers: ["Phase", "What happens", "Complete by"],
          rows: [
            ["Plan", "Agree on requirements, roles and dates", "{{plan_date}}"],
            ["Build", "Do the work and review progress together", "{{build_date}}"],
            ["Launch", "Test, train people and hand over", "{{launch_date}}"],
          ],
        }),
        heading("pp-h-budget", "h2", "Budget"),
        paragraph("pp-budget", "The total cost is {{total_cost}}. {{budget_details}}"),
        heading("pp-h-next", "h2", "Next steps"),
        list("pp-next", "numbered", [
          "Review this proposal and send any questions to {{contact_email}}.",
          "Confirm your approval by {{decision_date}}.",
          "Meet with us to start the planning phase.",
        ]),
      ],
    },
  },
  {
    slug: "workplace-policy",
    description:
      "Set out a policy clearly: key facts, purpose, who it covers, responsibilities, steps to follow and who to ask.",
    template: {
      id: "",
      title: "{{policy_name}} policy",
      language: "en",
      themeStyle: "report",
      themeColor: "grey",
      footerEnabled: true,
      footer: "{{organization_name}}",
      pageNumbersEnabled: true,
      blocks: [
        table("wp-facts", {
          caption: "Policy details",
          headings: "first-column",
          headers: ["Policy owner", "{{policy_owner}}"],
          rows: [
            ["Approved by", "{{approved_by}}"],
            ["Effective date", "{{effective_date}}"],
            ["Next review date", "{{review_date}}"],
          ],
        }),
        heading("wp-h-purpose", "h2", "Purpose"),
        paragraph("wp-purpose", "{{policy_purpose}}"),
        heading("wp-h-who", "h2", "Who this policy covers"),
        paragraph("wp-who", "This policy applies to {{who_is_covered}} at {{organization_name}}."),
        heading("wp-h-policy", "h2", "Policy statement"),
        paragraph("wp-policy", "{{policy_statement}}"),
        heading("wp-h-roles", "h2", "Responsibilities"),
        heading("wp-h-staff", "h3", "Everyone"),
        list("wp-staff", "bulleted", [
          "Read and follow this policy.",
          "Ask for help when something is not clear.",
          "Report concerns as soon as possible.",
        ]),
        heading("wp-h-managers", "h3", "Managers"),
        list("wp-managers", "bulleted", [
          "Make sure their team knows about this policy.",
          "Respond to questions and concerns promptly.",
          "Keep a record of any action taken.",
        ]),
        heading("wp-h-steps", "h2", "How to report a concern"),
        list("wp-steps", "numbered", [
          "Write down what happened, when and where.",
          "Contact {{policy_contact}} at {{contact_email}}.",
          "Expect a reply within {{response_time}}.",
        ]),
        callout(
          "wp-formats",
          "Need this in another format?",
          "Contact {{policy_contact}} to get this policy in large print, braille, audio or another language.",
        ),
      ],
    },
  },
  {
    slug: "business-letter",
    description:
      "A formal letter with sender and recipient details side by side, key points, a reply date and enclosures.",
    template: {
      id: "",
      title: "Letter: {{letter_subject}}",
      language: "en",
      themeStyle: "minimal",
      themeColor: "black",
      blocks: [
        paragraph("bl-date", "{{letter_date}}"),
        columns("bl-addresses", [
          rich("<p><strong>From</strong></p><p>{{sender_name}}<br>{{sender_organization}}<br>{{sender_address}}</p>"),
          rich("<p><strong>To</strong></p><p>{{recipient_name}}<br>{{recipient_organization}}<br>{{recipient_address}}</p>"),
        ]),
        divider("bl-divider"),
        paragraph("bl-greeting", "Dear {{recipient_name}},"),
        paragraph("bl-opening", "{{opening_paragraph}}"),
        paragraph("bl-points-intro", "The main points are:"),
        list("bl-points", "bulleted", ["{{key_point_1}}", "{{key_point_2}}", "{{key_point_3}}"]),
        paragraph("bl-closing", "{{closing_paragraph}}"),
        callout(
          "bl-reply",
          "Please reply by {{reply_date}}",
          "You can reach me at {{sender_email}} or {{sender_phone}}.",
        ),
        paragraph("bl-signoff", rich("<p>Sincerely,</p><p>{{sender_name}}<br>{{sender_job_title}}</p>")),
        heading("bl-h-enclosures", "h2", "Enclosures"),
        list("bl-enclosures", "numbered", ["{{enclosure_1}}", "{{enclosure_2}}"]),
      ],
    },
  },
  {
    slug: "how-to-guide",
    description:
      "Walk someone through a task: what they need, a warning, numbered steps and fixes for common problems.",
    template: {
      id: "",
      title: "How to {{task_name}}",
      language: "en",
      themeStyle: "soft",
      themeColor: "teal",
      pageNumbersEnabled: true,
      blocks: [
        paragraph("hg-intro", "This guide shows {{audience}} how to {{task_name}}. It takes about {{time_needed}}."),
        heading("hg-h-before", "h2", "Before you start"),
        paragraph("hg-before", "Make sure you have:"),
        list("hg-needs", "bulleted", ["{{item_needed_1}}", "{{item_needed_2}}", "{{item_needed_3}}"]),
        callout("hg-warning", "Warning", "{{warning_message}}"),
        heading("hg-h-steps", "h2", "Steps"),
        list(
          "hg-steps",
          "numbered",
          ["{{step_1}}", "{{step_1_detail}}", "{{step_2}}", "{{step_2_detail}}", "{{step_3}}", "{{step_3_detail}}"],
          [0, 1, 0, 1, 0, 1],
        ),
        heading("hg-h-check", "h2", "Check your work"),
        paragraph("hg-check", "You are finished when {{expected_result}}."),
        heading("hg-h-problems", "h2", "Fix common problems"),
        table("hg-problems", {
          caption: "Common problems and how to fix them",
          headings: "both",
          headers: ["Problem", "What to try"],
          rows: [
            ["{{problem_1}}", "{{solution_1}}"],
            ["{{problem_2}}", "{{solution_2}}"],
          ],
        }),
        divider("hg-divider"),
        heading("hg-h-help", "h2", "Get help"),
        paragraph("hg-help", "If you are still stuck, contact {{support_contact}} at {{support_email}}."),
      ],
    },
  },
  {
    slug: "newsletter",
    description:
      "Share news with staff, members or families: a lead story, two short updates, upcoming dates and ways to get involved.",
    template: {
      id: "",
      title: "{{newsletter_name}}: {{issue_date}}",
      language: "en",
      themeStyle: "bold",
      themeColor: "purple",
      footerEnabled: true,
      footer: "{{organization_name}}",
      pageNumbersEnabled: true,
      blocks: [
        paragraph("nl-welcome", "{{welcome_message}}"),
        heading("nl-h-lead", "h2", "{{lead_story_title}}"),
        paragraph("nl-lead", "{{lead_story}}"),
        callout("nl-highlight", "Highlight", "{{highlight}}"),
        heading("nl-h-updates", "h2", "In brief"),
        columns("nl-updates", [
          rich("<p><strong>{{update_1_title}}</strong></p><p>{{update_1}}</p>"),
          rich("<p><strong>{{update_2_title}}</strong></p><p>{{update_2}}</p>"),
        ]),
        heading("nl-h-dates", "h2", "Upcoming dates"),
        table("nl-dates", {
          caption: "Upcoming events with date and location",
          headings: "both",
          headers: ["Event", "Date", "Location"],
          rows: [
            ["{{event_1}}", "{{event_1_date}}", "{{event_1_location}}"],
            ["{{event_2}}", "{{event_2_date}}", "{{event_2_location}}"],
            ["{{event_3}}", "{{event_3_date}}", "{{event_3_location}}"],
          ],
        }),
        heading("nl-h-involved", "h2", "Get involved"),
        list("nl-involved", "bulleted", ["{{way_to_help_1}}", "{{way_to_help_2}}"]),
        divider("nl-divider"),
        paragraph("nl-contact", "Questions or story ideas? Email {{contact_email}}."),
      ],
    },
  },
];
