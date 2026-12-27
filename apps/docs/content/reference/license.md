---
title: "License and commercial use"
order: 10
description: "Functional Source License 1.1 terms, the Apache 2.0 future license, commercial and competing use, trademarks, and contributor terms."
---

# License and commercial use

## FSL 1.1 terms

The repository root `LICENSE` is the **Functional Source License, Version 1.1, ALv2 Future License**, abbreviation `FSL-1.1-ALv2`, with **Copyright 2026 Harnesys**. It applies to each version of the Software offered under these terms (indicated by inclusion of the terms with the Software). Subject to the License Grant, Patents, Redistribution, and Trademark clauses, it grants the right to use, copy, modify, create derivative works, publicly perform, publicly display, and redistribute the Software for any **Permitted Purpose**.

A **Permitted Purpose** is any purpose other than a **Competing Use**. The license text specifically includes:

1. internal use and access;
2. non-commercial education;
3. non-commercial research;
4. professional services you provide to a licensee using the Software in accordance with the terms.

**Redistribution:** the terms apply to all copies, modifications, and derivatives. If you redistribute copies, modifications, or derivatives, you must include a copy of or link to the terms and not remove copyright notices provided in or with the Software.

**Patents:** the grant includes a patent license to the extent a Permitted Purpose would necessarily infringe the licensor's patents; if you claim that the Software infringes or contributes to infringement, your patent license ends immediately. **Disclaimer:** the Software is provided "AS IS" without warranties and with no liability for indirect, special, incidental, or consequential damages.

**Other packages:** `packages/sdk` (`@harnesys/sdk`) and `packages/create-addon` (`@harnesys/create-addon`) each declare the **MIT License** in their own `package.json` and `LICENSE` files (`Copyright (c) 2026 Harnesys`). Root package metadata is `"license": "SEE LICENSE IN LICENSE"`.

## Converting to Apache 2.0

The `LICENSE` includes a **Grant of Future License**: an irrevocable additional license to use the Software under the **Apache License, Version 2.0**, effective on the **second anniversary of the date the Software is made available**. On or after that date you may use the Software under Apache 2.0, with the standard Apache notice:

```text
Licensed under the Apache License, Version 2.0 (the "License");
you may not use this file except in compliance with the License.
You may obtain a copy of the License at
http://www.apache.org/licenses/LICENSE-2.0
```

There is no file conversion step in the repository: the grant is in the FSL terms and takes effect per version on its second-anniversary date. `scripts/release.ts` and the release workflow do not modify license files.

## Commercial use

Commercial use is permitted only within the Permitted Purpose definition. **Competing Use** means making the Software available to others in a commercial product or service that:

1. substitutes for the Software;
2. substitutes for any other product or service Harnesys offers using the Software that exists as of the date the Software is made available; or
3. offers the same or substantially similar functionality as the Software.

Internal business use, non-commercial education and research, and professional services for a licensee are explicitly listed as Permitted Purposes. A commercial product or service that is a Competing Use falls outside the license grant; the repository contains no commercial license terms or contact form beyond the licensor's copyright notice and the CLA maintainer address (`mikestotik@gmail.com`). This page summarizes `LICENSE` and `CLA.md`; the files themselves are authoritative.

## Trademark

Under the Trademark clause, except for displaying the License Details and identifying Harnesys as the origin of the Software, you have no right to use Harnesys' trademarks, trade names, service marks, or product names. The repository defines no separate trademark policy file.

## Contributions

`CLA.md` is the Contributor License Agreement. Submitting a contribution — including a pull request, patch, issue attachment, or other material intended for inclusion in or documentation of the Project — accepts the agreement for present and future contributions. You keep copyright; you grant the Project:

- a perpetual, worldwide, non-exclusive, royalty-free, irrevocable copyright license to reproduce, prepare derivative works, display, perform, sublicense, and distribute contributions and derivatives;
- the right to license and relicense contributions under any terms the Project chooses, including the current Functional Source License, any future version, Apache License 2.0, or a commercial license;
- a perpetual, worldwide, non-exclusive, royalty-free, irrevocable patent license for claims necessarily infringed by the contribution, with termination if the contributor institutes patent litigation over the contribution or Project.

The agreement requires representations that you are entitled to grant the licenses, contributions are original or properly licensed, employer rights are cleared, third-party rights are not violated, and third-party licenses/restrictions are disclosed. Contributions are provided "as is" without warranty; the Project is not obligated to use, merge, or distribute them.

For a contribution on behalf of a company or legal entity, the entity must also accept the Agreement: an authorized representative states acceptance in writing to `mikestotik@gmail.com` and lists the individuals authorized to contribute for the entity. Acceptance is by submitting a contribution after reading the CLA; where sign-off is requested on a pull request, this comment or commit trailer records acceptance:

```text
I have read the CLA Document and I hereby sign the CLA
```
