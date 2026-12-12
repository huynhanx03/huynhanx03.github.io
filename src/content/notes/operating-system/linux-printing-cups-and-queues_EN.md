---
title: "Printing on Linux: CUPS, Queues, and Drivers"
category: "Operating System"
tags: ["linux", "printing", "cups"]
description: "Trace a print command from an application through the print queue, CUPS scheduler, filters, and device to locate failures."
updated: 2026-10-29
translationKey: "operating-system/linux-printing-cups-and-queues"
---

A print command usually does not write raw bytes directly to a printer. The application creates a job; the printing system puts it in a queue; a scheduler selects an appropriate backend, driver, or filter and sends the data to the device over USB or a network.

## Queues and CUPS

CUPS provides a scheduler and queue management on many Linux desktops. A queue represents a printer and its configuration; it does not have to be a physically attached device. A print server can share a queue with network clients.

CUPS uses IPP for clients to submit and manage print jobs; IPP commonly runs over HTTP on TCP port 631. A print path may begin with an application creating PDF or PostScript, pass through a queue and filter/driver to convert it to a printer-understood format, then use a backend to send it to the printer. Some steps may be skipped if the application or printer already uses a compatible format.

Jobs have state and may queue while the device is offline. `lpstat -t` shows queues and jobs; `lpq` shows the queue; `cancel` cancels a job. The CUPS web UI/API can manage printers, so access should be restricted.

## Drivers, filters, and protocols

A filter converts document data into a format suitable for the printer. The path does not always need every step:

    application → job → queue / scheduler → optional filter → backend → printer

An application may submit PDF or another format; the printing system may convert it through one or more filters, then a backend communicates with the device over USB or a network. A queue is a configured logical destination with its own state, not necessarily one physical printer. A job usually has an ID and is processed asynchronously: a successful submission only means the job was accepted, not that paper came out of the printer.

IPP is a network printing protocol. IPP Everywhere lets compatible printers publish their capabilities so clients can print without installing software for each model. Some printers still rely on filters or PPD-based configuration packaged by a distribution; choices and support vary by CUPS version, distribution, and device. Upstream documentation is moving toward Printer Applications that wrap older drivers and present them as IPP printers, so do not assume every Linux system uses the same pipeline.

PostScript was once an important intermediate format in Unix printing. Today applications and printers may exchange PDF or other formats; a filter only needs to produce data that the backend/printer supports. Driverless does not mean there is no pipeline or no state to inspect; it reduces dependence on software specific to one model.

### Two conversion paths: PPD drivers and IPP driverless printing

In the traditional driver-based path described by the book, an application often creates PostScript, although that step is optional. If a printer does not understand PostScript, a **raster image processor (RIP)** filter converts each page into a bitmap. Ghostscript is one example in the system the book describes. A driver uses a device description such as a PPD to learn the resolution, page sizes, and options such as trays or duplex printing, then produces data the printer understands. Only then does a backend send the final data to its endpoint.

| Stage | PPD/driver path | Current IPP driverless path |
| --- | --- | --- |
| Device capabilities | A model-specific PPD and driver describe options, filters, and output format. | The printer advertises formats and options through IPP; the client chooses among them. |
| Page conversion | One or more filters may convert the document; a RIP rasterizes pages when needed; the driver turns raster data or a page description into the device's language. | The scheduler runs only the filters needed to produce a format the printer accepts. Driverless does not mean “no conversion.” |
| Data transfer | A backend sends the output over USB or a network protocol. | A backend still sends the job; transport and device state can still fail. |

Upstream CUPS has marked PPD printer-driver support as `deprecated`: a build may still support this path, but it is no longer the recommended direction; deprecation does not mean every older printer immediately stops working. Printer Applications can bridge some devices that do not support driverless standards. The PostScript → Ghostscript/RIP → PPD-driver path is therefore real and helps explain the book, but it is not the required pipeline for every current Linux printer. If a filter has finished successfully but the job fails during transmission, move diagnosis to the backend, endpoint, and printer state instead of changing the document.

**Check your understanding:** A PDF job enters the queue, the filter reports successful conversion, but the backend cannot connect to an IPP printer. Is conversion or transport failing? The failure is at the backend/transport stage; depending on configuration, the queue may retain the job for retry or report its state.

## Diagnose along the path

Trace the path from start to finish and change only one layer at a time:

1. Did the application create the right document? Try a simple one-page file to separate application and format problems.
2. Did the job reach the intended destination? Use `lpstat -t` or `lpstat -p -d`; a queue may be paused, disabled, or not accepting jobs.
3. Has the scheduler processed it? Use `lpq` to inspect the queue and `cancel JOB_ID` to remove the specific job sent by mistake.
4. If the job left the queue but the printer did not print, inspect filters/backends and CUPS logs; verify the IPP address, DNS, route, firewall, cable, paper, and device state.
5. Resubmit only after you know where the earlier job is; repeatedly submitting a large document often creates duplicate copies.

`lpinfo -v` lists the backends or device URIs currently visible to the system. A network queue commonly points to an `ipp://` or `ipps://` address; use the endpoint provided by the printer or administrator instead of guessing its path.

## Queues, administration, and sensitive data

CUPS may provide a web interface at `http://localhost:631` when the service and configuration allow it. The administration page can change printers and queues, so do not expose it to the public internet. Prefer the distribution's configuration tool when available. CUPS commonly stores configuration under `/etc/cups`, but formats and administration vary by version.

Print jobs can contain contracts, personal records, or internal material. The scheduler and filters may write data to a spool; restrict access, retention time, and administrator privileges as you would for other sensitive data. Filters and backends commonly run under a restricted service account; do not run an unfamiliar filter as root to troubleshoot.

## Check your understanding

**Is a queue the same as a physical printer?** No.

**Does a stuck job prove the driver is broken?** No; the device may be offline, or there may be a connection, filter, or queue-policy issue.

**For a network printer, is checking the desktop enough?** No; check the network path and printer service too.

**Does a successful `lp` command prove the document printed?** No. It may only prove that the scheduler accepted the job.

**Does a driverless printer mean there is no filter or queue?** No. The system may still need a scheduler and format conversion; driverless mainly reduces model-specific setup.

## Further reading

Linux desktops include many user services and sessions; logind, the display server, and device permissions work together to create a session.

## Sources

- Brian Ward, *How Linux Works*, 3rd ed., Chapter 14, pp. 360–362: print-job path, CUPS, IPP, and filters.
- [CUPS overview](https://openprinting.github.io/cups/doc/overview.html), [CUPS design description](https://openprinting.github.io/cups/doc/spec-design.html), and [filter/backend interface](https://openprinting.github.io/cups/doc/api-filter.html).
- [OpenPrinting: Printer Applications and Printer Drivers](https://openprinting.github.io/cups/drivers.html).
- [OpenPrinting: driverless printing](https://openprinting.github.io/driverless) and [printer applications](https://openprinting.github.io/upcoming-technologies/01-printer-application).
- [IPP Everywhere](https://www.pwg.org/ipp/everywhere.html).
