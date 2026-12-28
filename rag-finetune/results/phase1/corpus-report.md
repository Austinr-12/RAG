# Corpus quality report

Chunks file: `data/generated/chunks.jsonl`  
Documents: **104** (45 PDFs, 43%), chunks: **12645**, documents passing all heuristics: **100/104**

## Per library

| library | docs | ok | PDFs | chunks |
|---|---|---|---|---|
| classic-books | 6 | 6 | 0 | 1747 |
| copyright-office | 7 | 7 | 7 | 136 |
| django-docs | 7 | 7 | 0 | 272 |
| earth-and-space | 4 | 4 | 4 | 308 |
| health-guides | 4 | 3 | 4 | 492 |
| home-hazards | 4 | 4 | 4 | 131 |
| money-and-home | 5 | 5 | 5 | 651 |
| python-tutorial | 8 | 8 | 0 | 311 |
| rust-book | 8 | 8 | 0 | 195 |
| security-standards | 7 | 7 | 7 | 1808 |
| tax-help | 7 | 7 | 7 | 1855 |
| us-founding-documents | 9 | 9 | 0 | 1844 |
| wikipedia-history | 7 | 7 | 0 | 756 |
| wikipedia-science | 7 | 6 | 0 | 682 |
| wikipedia-technology | 7 | 6 | 0 | 581 |
| workplace-safety | 7 | 6 | 7 | 876 |

## Per document

| document | library | chunks | chars | alpha | short lines | mean chunk | verdict |
|---|---|---|---|---|---|---|---|
| cfpb-your-home-loan-toolkit.pdf | money-and-home | 73 | 70457 | 0.755 | 0.39 | 958 | ok |
| copyright-circular-01-copyright-basics.pdf | copyright-office | 33 | 30707 | 0.8 | 0.147 | 927 | ok |
| copyright-circular-02-copyright-registration.pdf | copyright-office | 23 | 22016 | 0.8 | 0.188 | 954 | ok |
| copyright-circular-03-copyright-notice.pdf | copyright-office | 15 | 13267 | 0.782 | 0.231 | 881 | ok |
| copyright-circular-09-works-made-for-hire.pdf | copyright-office | 17 | 15294 | 0.777 | 0.25 | 897 | ok |
| copyright-circular-14-derivative-works.pdf | copyright-office | 18 | 16924 | 0.799 | 0.139 | 938 | ok |
| copyright-circular-15a-duration-of-copyright.pdf | copyright-office | 13 | 12308 | 0.76 | 0.142 | 945 | ok |
| copyright-circular-33-works-not-protected.pdf | copyright-office | 17 | 15691 | 0.794 | 0.194 | 919 | ok |
| django-howto-deployment-checklist.txt | django-docs | 14 | 12627 | 0.727 | 0.249 | 888 | ok |
| django-intro-tutorial01.txt | django-docs | 16 | 13758 | 0.706 | 0.33 | 814 | ok |
| django-intro-tutorial02.txt | django-docs | 36 | 30306 | 0.71 | 0.271 | 804 | ok |
| django-intro-tutorial03.txt | django-docs | 25 | 22692 | 0.694 | 0.216 | 866 | ok |
| django-topics-db-models.txt | django-docs | 95 | 80390 | 0.704 | 0.272 | 793 | ok |
| django-topics-http-urls.txt | django-docs | 50 | 42888 | 0.7 | 0.285 | 812 | ok |
| django-topics-templates.txt | django-docs | 36 | 32116 | 0.721 | 0.243 | 847 | ok |
| epa-brief-guide-to-mold-moisture.pdf | home-hazards | 23 | 20543 | 0.797 | 0.417 | 890 | ok |
| epa-citizens-guide-to-radon.pdf | home-hazards | 40 | 37251 | 0.779 | 0.41 | 928 | ok |
| epa-protect-your-family-from-lead.pdf | home-hazards | 33 | 30964 | 0.773 | 0.319 | 936 | ok |
| epa-renovate-right-lead-hazard-brochure.pdf | home-hazards | 35 | 33674 | 0.785 | 0.296 | 961 | ok |
| federal-reserve-purposes-and-functions-ch1.pdf | money-and-home | 14 | 13137 | 0.794 | 0.383 | 935 | ok |
| federal-reserve-purposes-and-functions-ch3-monetary-policy.pdf | money-and-home | 104 | 100647 | 0.806 | 0.194 | 965 | ok |
| federal-reserve-purposes-and-functions-ch4-financial-stability.pdf | money-and-home | 50 | 47899 | 0.806 | 0.401 | 956 | ok |
| federal-reserve-the-fed-explained.pdf | money-and-home | 410 | 390057 | 0.811 | 0.258 | 949 | ok |
| gutenberg-1-declaration-of-independence.txt | us-founding-documents | 40 | 38282 | 0.778 | 0.083 | 925 | ok |
| gutenberg-11-alices-adventures-in-wonderland.txt | classic-books | 218 | 210031 | 0.736 | 0.111 | 931 | ok |
| gutenberg-132-the-art-of-war.txt | classic-books | 441 | 425201 | 0.755 | 0.093 | 938 | ok |
| gutenberg-1404-the-federalist-papers-part1of4.txt | us-founding-documents | 417 | 370303 | 0.811 | 0.071 | 885 | ok |
| gutenberg-1404-the-federalist-papers-part2of4.txt | us-founding-documents | 409 | 369806 | 0.81 | 0.056 | 902 | ok |
| gutenberg-1404-the-federalist-papers-part3of4.txt | us-founding-documents | 410 | 369338 | 0.811 | 0.061 | 898 | ok |
| gutenberg-1404-the-federalist-papers-part4of4.txt | us-founding-documents | 408 | 364245 | 0.806 | 0.06 | 890 | ok |
| gutenberg-16-peter-pan.txt | classic-books | 365 | 352607 | 0.747 | 0.154 | 936 | ok |
| gutenberg-1952-the-yellow-wallpaper.txt | classic-books | 68 | 65128 | 0.758 | 0.125 | 924 | ok |
| gutenberg-2-bill-of-rights.txt | us-founding-documents | 30 | 28323 | 0.776 | 0.078 | 910 | ok |
| gutenberg-3-jfk-inaugural-address.txt | us-founding-documents | 36 | 34319 | 0.771 | 0.062 | 923 | ok |
| gutenberg-36-the-war-of-the-worlds.txt | classic-books | 472 | 455536 | 0.775 | 0.073 | 943 | ok |
| gutenberg-5-united-states-constitution.txt | us-founding-documents | 63 | 60350 | 0.781 | 0.117 | 928 | ok |
| gutenberg-8-lincoln-second-inaugural-address.txt | us-founding-documents | 31 | 29832 | 0.778 | 0.063 | 931 | ok |
| gutenberg-844-the-importance-of-being-earnest.txt | classic-books | 183 | 176611 | 0.746 | 0.393 | 926 | ok |
| irs-publication-463-travel-gift-car-expenses.pdf | tax-help | 361 | 350117 | 0.747 | 0.191 | 968 | ok |
| irs-publication-501-dependents-standard-deduction.pdf | tax-help | 257 | 251034 | 0.754 | 0.197 | 976 | ok |
| irs-publication-502-medical-and-dental-expenses.pdf | tax-help | 149 | 145205 | 0.777 | 0.263 | 973 | ok |
| irs-publication-523-selling-your-home.pdf | tax-help | 159 | 152901 | 0.738 | 0.211 | 960 | ok |
| irs-publication-590a-ira-contributions.pdf | tax-help | 345 | 334314 | 0.702 | 0.23 | 967 | ok |
| irs-publication-936-home-mortgage-interest.pdf | tax-help | 126 | 122129 | 0.753 | 0.221 | 968 | ok |
| irs-publication-970-tax-benefits-for-education.pdf | tax-help | 458 | 445896 | 0.761 | 0.247 | 971 | ok |
| nasa-artemis-ii-press-kit.pdf | earth-and-space | 64 | 60799 | 0.773 | 0.204 | 946 | ok |
| nasa-webb-fact-sheet.pdf | earth-and-space | 4 | 3875 | 0.815 | 0.224 | 968 | ok |
| nhlbi-dash-eating-plan-guide.pdf | health-guides | 89 | 82096 | 0.719 | 0.679 | 916 | short-lines |
| nhlbi-your-guide-to-a-healthy-heart.pdf | health-guides | 189 | 180780 | 0.746 | 0.238 | 951 | ok |
| nhlbi-your-guide-to-healthy-sleep.pdf | health-guides | 131 | 125818 | 0.78 | 0.259 | 958 | ok |
| nhlbi-your-guide-to-physical-activity-and-your-heart.pdf | health-guides | 83 | 76968 | 0.733 | 0.246 | 922 | ok |
| nist-cswp-29-cybersecurity-framework-2.pdf | security-standards | 90 | 85937 | 0.799 | 0.192 | 950 | ok |
| nist-sp-800-171r2-protecting-cui.pdf | security-standards | 377 | 359689 | 0.762 | 0.287 | 948 | ok |
| nist-sp-800-207-zero-trust-architecture.pdf | security-standards | 203 | 193847 | 0.775 | 0.212 | 951 | ok |
| nist-sp-800-30r1-risk-assessments.pdf | security-standards | 419 | 398891 | 0.79 | 0.26 | 948 | ok |
| nist-sp-800-61r2-incident-handling-guide.pdf | security-standards | 302 | 284652 | 0.796 | 0.129 | 941 | ok |
| nist-sp-800-63-3-digital-identity-guidelines.pdf | security-standards | 201 | 188611 | 0.775 | 0.265 | 934 | ok |
| nist-sp-800-88r1-media-sanitization.pdf | security-standards | 216 | 203432 | 0.782 | 0.155 | 938 | ok |
| osha-3021-workers-rights.pdf | workplace-safety | 61 | 58849 | 0.791 | 0.168 | 963 | ok |
| osha-3071-job-hazard-analysis.pdf | workplace-safety | 69 | 64049 | 0.714 | 0.484 | 925 | short-lines |
| osha-3088-workplace-emergencies-evacuations.pdf | workplace-safety | 61 | 57045 | 0.717 | 0.159 | 929 | ok |
| osha-3122-principal-emergency-response.pdf | workplace-safety | 203 | 193675 | 0.725 | 0.35 | 951 | ok |
| osha-3151-personal-protective-equipment.pdf | workplace-safety | 87 | 83713 | 0.759 | 0.221 | 951 | ok |
| osha-3170-safeguarding-equipment.pdf | workplace-safety | 225 | 218966 | 0.789 | 0.261 | 969 | ok |
| osha-small-business-safety-handbook.pdf | workplace-safety | 170 | 160377 | 0.775 | 0.251 | 931 | ok |
| python-tutorial-03-introduction.txt | python-tutorial | 28 | 24396 | 0.615 | 0.439 | 811 | ok |
| python-tutorial-04-control-flow.txt | python-tutorial | 61 | 52298 | 0.647 | 0.399 | 792 | ok |
| python-tutorial-05-data-structures.txt | python-tutorial | 42 | 35550 | 0.612 | 0.393 | 793 | ok |
| python-tutorial-06-modules.txt | python-tutorial | 36 | 31827 | 0.692 | 0.292 | 839 | ok |
| python-tutorial-07-input-and-output.txt | python-tutorial | 31 | 26479 | 0.665 | 0.304 | 814 | ok |
| python-tutorial-08-errors-and-exceptions.txt | python-tutorial | 38 | 31678 | 0.647 | 0.389 | 758 | ok |
| python-tutorial-09-classes.txt | python-tutorial | 59 | 48878 | 0.714 | 0.363 | 785 | ok |
| python-tutorial-10-standard-library-tour.txt | python-tutorial | 16 | 14300 | 0.659 | 0.395 | 841 | ok |
| rust-book-ch03-01-variables-and-mutability.md | rust-book | 14 | 11838 | 0.763 | 0.183 | 841 | ok |
| rust-book-ch03-02-data-types.md | rust-book | 26 | 22007 | 0.717 | 0.253 | 832 | ok |
| rust-book-ch04-01-what-is-ownership.md | rust-book | 38 | 32410 | 0.75 | 0.198 | 848 | ok |
| rust-book-ch04-02-references-and-borrowing.md | rust-book | 14 | 13052 | 0.754 | 0.273 | 925 | ok |
| rust-book-ch06-01-defining-an-enum.md | rust-book | 24 | 20152 | 0.747 | 0.309 | 833 | ok |
| rust-book-ch08-01-vectors.md | rust-book | 17 | 14717 | 0.743 | 0.254 | 860 | ok |
| rust-book-ch09-02-recoverable-errors-with-result.md | rust-book | 41 | 34092 | 0.732 | 0.255 | 823 | ok |
| rust-book-ch10-01-generic-data-types.md | rust-book | 21 | 18417 | 0.733 | 0.296 | 869 | ok |
| usgs-this-dynamic-earth.pdf | earth-and-space | 205 | 194535 | 0.792 | 0.114 | 947 | ok |
| usgs-this-dynamic-planet.pdf | earth-and-space | 35 | 33483 | 0.789 | 0.079 | 956 | ok |
| wikipedia-antibiotic.txt | wikipedia-science | 74 | 61517 | 0.826 | 0.204 | 829 | ok |
| wikipedia-apollo-11.txt | wikipedia-history | 125 | 103667 | 0.788 | 0.183 | 827 | ok |
| wikipedia-black-hole.txt | wikipedia-science | 113 | 95394 | 0.752 | 0.493 | 786 | short-lines |
| wikipedia-crispr-gene-editing.txt | wikipedia-science | 98 | 79669 | 0.814 | 0.256 | 810 | ok |
| wikipedia-domain-name-system.txt | wikipedia-technology | 82 | 68123 | 0.792 | 0.218 | 827 | ok |
| wikipedia-first-transcontinental-railroad.txt | wikipedia-history | 147 | 124264 | 0.79 | 0.139 | 843 | ok |
| wikipedia-global-positioning-system.txt | wikipedia-technology | 132 | 110878 | 0.744 | 0.439 | 785 | ok |
| wikipedia-great-fire-of-london.txt | wikipedia-history | 60 | 52194 | 0.794 | 0.175 | 868 | ok |
| wikipedia-hubble-space-telescope.txt | wikipedia-history | 136 | 111935 | 0.798 | 0.193 | 820 | ok |
| wikipedia-lithium-ion-battery.txt | wikipedia-technology | 88 | 71058 | 0.753 | 0.358 | 752 | ok |
| wikipedia-magna-carta.txt | wikipedia-history | 111 | 88666 | 0.794 | 0.251 | 796 | ok |
| wikipedia-panama-canal.txt | wikipedia-history | 119 | 97607 | 0.777 | 0.117 | 818 | ok |
| wikipedia-periodic-table.txt | wikipedia-science | 143 | 122304 | 0.799 | 0.138 | 853 | ok |
| wikipedia-photosynthesis.txt | wikipedia-science | 77 | 63060 | 0.819 | 0.174 | 816 | ok |
| wikipedia-plate-tectonics.txt | wikipedia-science | 92 | 75645 | 0.812 | 0.158 | 820 | ok |
| wikipedia-public-key-cryptography.txt | wikipedia-technology | 33 | 27139 | 0.814 | 0.264 | 819 | ok |
| wikipedia-qr-code.txt | wikipedia-technology | 71 | 60544 | 0.663 | 0.652 | 739 | short-lines |
| wikipedia-rosetta-stone.txt | wikipedia-history | 58 | 49791 | 0.799 | 0.174 | 856 | ok |
| wikipedia-solid-state-drive.txt | wikipedia-technology | 67 | 53965 | 0.795 | 0.255 | 802 | ok |
| wikipedia-transmission-control-protocol.txt | wikipedia-technology | 108 | 90686 | 0.782 | 0.233 | 837 | ok |
| wikipedia-vaccine.txt | wikipedia-science | 85 | 67931 | 0.821 | 0.251 | 796 | ok |

## Flagged

- `nhlbi-dash-eating-plan-guide.pdf` (health-guides): short-lines
- `osha-3071-job-hazard-analysis.pdf` (workplace-safety): short-lines
- `wikipedia-black-hole.txt` (wikipedia-science): short-lines
- `wikipedia-qr-code.txt` (wikipedia-technology): short-lines
